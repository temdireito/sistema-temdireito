// Confere o token do Cloudflare Access e devolve o usuário logado.
// O Access já bloqueia quem não está na lista; esta checagem é uma segunda camada.

function b64urlParaBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function b64urlParaTexto(s) {
  return new TextDecoder().decode(b64urlParaBytes(s));
}

const cacheChaves = new Map();

async function chavesDoTime(iss) {
  const cache = cacheChaves.get(iss);
  if (cache && cache.expira > Date.now()) return cache.chaves;
  const resp = await fetch(`${iss}/cdn-cgi/access/certs`);
  if (!resp.ok) throw new Error("Não foi possível obter as chaves do Access");
  const { keys } = await resp.json();
  cacheChaves.set(iss, { chaves: keys, expira: Date.now() + 3600_000 });
  return keys;
}

export async function usuarioLogado(request, env) {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return { erro: "Acesso sem login do Cloudflare Access." };

  const partes = token.split(".");
  if (partes.length !== 3) return { erro: "Token inválido." };
  const [h, p, s] = partes;

  let cabecalho, dados;
  try {
    cabecalho = JSON.parse(b64urlParaTexto(h));
    dados = JSON.parse(b64urlParaTexto(p));
  } catch {
    return { erro: "Token ilegível." };
  }

  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(dados.iss || "")) {
    return { erro: "Emissor do token não reconhecido." };
  }
  const auds = Array.isArray(dados.aud) ? dados.aud : [dados.aud];
  if (!auds.includes(env.ACCESS_AUD)) return { erro: "Token de outro aplicativo." };
  if (!dados.exp || dados.exp * 1000 < Date.now()) return { erro: "Sessão expirada. Recarregue a página." };

  const chaves = await chavesDoTime(dados.iss);
  const jwk = chaves.find((k) => k.kid === cabecalho.kid);
  if (!jwk) return { erro: "Chave do token não encontrada." };

  const chave = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const valido = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    chave,
    b64urlParaBytes(s),
    new TextEncoder().encode(`${h}.${p}`)
  );
  if (!valido) return { erro: "Assinatura do token inválida." };

  const email = String(dados.email || "").toLowerCase();
  const usuario = await env.DB.prepare("SELECT * FROM usuarios WHERE email = ? AND ativo = 1")
    .bind(email)
    .first();
  if (!usuario) return { erro: `O e-mail ${email} não está cadastrado no sistema.` };
  return { usuario };
}
