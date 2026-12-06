// Administração: equipe, perfis e liberação do login na Cloudflare.
import { esc } from "./ui.js";

export const PERFIS = {
  admin: "Administrador",
  advogado: "Advogado com autonomia",
  estagiario: "Estagiário",
  leitura: "Somente leitura",
};

export const DESCRICAO_PERFIS = {
  admin: "Vê e edita tudo, inclusive a administração. Vê as tarefas de todos.",
  advogado: "Edita processos, clientes e pastas. Vê apenas as tarefas atribuídas a ele.",
  estagiario: "Consulta processos e trabalha nas tarefas atribuídas a ele.",
  leitura: "Apenas consulta. Não altera nada.",
};

// Conta e política do Cloudflare Access (identificadores, não são senhas).
const CONTA_CF = "e7f0aba4869b0665280a9f3e79202e63";
const POLITICA_CF = "85bb532e-aa9c-4b3d-8a5a-14bd5c72b565";

export function rotuloPerfil(papel) {
  return PERFIS[papel] || papel;
}

export async function telaAdmin(env, msg = "") {
  const { results } = await env.DB.prepare("SELECT * FROM usuarios ORDER BY ativo DESC, papel, nome").all();
  const auto = Boolean(env.CLOUDFLARE_API_TOKEN);
  const opcoes = (sel) =>
    Object.entries(PERFIS).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${v}</option>`).join("");

  const linhas = results
    .map(
      (u) => `<tr style="${u.ativo ? "" : "opacity:.5"}"><td colspan="6" style="padding:0">
      <form class="linha" method="post" action="/admin/usuario" style="margin:0;padding:10px 6px;align-items:center">
        <input type="hidden" name="email_original" value="${esc(u.email)}">
        <label style="flex:1 1 160px">Nome<input name="nome" value="${esc(u.nome)}" required></label>
        <label style="flex:1 1 220px">E-mail<input name="email" value="${esc(u.email)}" readonly></label>
        <label>Perfil<select name="papel">${opcoes(u.papel)}</select></label>
        <label style="flex-direction:row;align-items:center;gap:4px;color:var(--azul)"><input type="checkbox" name="le_publicacoes" value="1" ${u.le_publicacoes ? "checked" : ""}>Lê publicações</label>
        <label style="flex-direction:row;align-items:center;gap:4px;color:var(--azul)"><input type="checkbox" name="valida_pecas" value="1" ${u.valida_pecas ? "checked" : ""}>Valida peças</label>
        <label style="flex-direction:row;align-items:center;gap:4px;color:var(--azul)"><input type="checkbox" name="ativo" value="1" ${u.ativo ? "checked" : ""}>Ativo</label>
        <button class="claro">Salvar</button>
      </form></td></tr>`
    )
    .join("");

  return `${msg ? `<div class="aviso">${esc(msg)}</div>` : ""}
    <div class="painel"><h2>Equipe</h2><div class="sub">Perfil, permissões e situação de cada colaborador</div>
      <table>${linhas}</table></div>
    <div class="grade">
      <div class="painel"><h2>Novo colaborador</h2><div class="sub">O login é por código enviado ao e-mail. Não há senha</div>
        <form class="linha" method="post" action="/admin/usuario">
          <label style="flex:1 1 100%">Nome<input name="nome" required></label>
          <label style="flex:1 1 100%">E-mail<input name="email" type="email" required></label>
          <label>Perfil<select name="papel">${opcoes("estagiario")}</select></label>
          <label style="flex-direction:row;align-items:center;gap:4px;color:var(--azul)"><input type="checkbox" name="le_publicacoes" value="1">Lê publicações</label>
          <label style="flex-direction:row;align-items:center;gap:4px;color:var(--azul)"><input type="checkbox" name="valida_pecas" value="1">Valida peças</label>
          <input type="hidden" name="ativo" value="1">
          <button class="ocre">Cadastrar</button>
        </form></div>
      <div class="painel"><h2>Perfis e liberação do login</h2><div class="sub">Como funciona o acesso</div>
        ${Object.entries(PERFIS).map(([k, v]) => `<div class="item"><strong>${v}</strong><div class="quando">${DESCRICAO_PERFIS[k]}</div></div>`).join("")}
        <div class="item"><strong>Liberação na Cloudflare: ${auto ? "automática" : "manual"}</strong>
          <div class="quando">${
            auto
              ? "Ao cadastrar, desativar ou reativar alguém, o sistema atualiza a lista de e-mails da política Equipe Tem Direito."
              : "Depois de cadastrar aqui, inclua o e-mail na política Equipe Tem Direito (Zero Trust → Controles de acesso → Políticas). Para automatizar, crie um token de API da Cloudflare com permissão de edição do Access e salve como segredo CLOUDFLARE_API_TOKEN no Worker."
          }</div></div>
        ${auto ? `<form method="post" action="/admin/sincronizar"><button class="claro">Sincronizar lista da Cloudflare agora</button></form>` : ""}
      </div>
    </div>`;
}

export async function salvarUsuario(env, form, eu) {
  const email = String(form.get("email_original") || form.get("email") || "").trim().toLowerCase();
  const nome = String(form.get("nome") || "").trim();
  const papel = PERFIS[form.get("papel")] ? String(form.get("papel")) : "estagiario";
  if (!email || !nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return "E-mail ou nome inválido.";
  if (eu && email === eu.email && (papel !== "admin" || !form.get("ativo"))) {
    return "Você não pode retirar o seu próprio perfil de administrador nem se desativar. Peça a outro administrador.";
  }
  await env.DB.prepare(
    `INSERT INTO usuarios (email, nome, papel, le_publicacoes, valida_pecas, ativo) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET nome = excluded.nome, papel = excluded.papel,
       le_publicacoes = excluded.le_publicacoes, valida_pecas = excluded.valida_pecas, ativo = excluded.ativo`
  ).bind(email, nome, papel, form.get("le_publicacoes") ? 1 : 0, form.get("valida_pecas") ? 1 : 0, form.get("ativo") ? 1 : 0).run();
  // Garante ao menos um administrador ativo.
  const admins = await env.DB.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE papel = 'admin' AND ativo = 1").first();
  if (!admins?.n) {
    await env.DB.prepare("UPDATE usuarios SET papel = 'admin', ativo = 1 WHERE email = ?").bind(email).run();
    return "O sistema precisa de pelo menos um administrador ativo. A alteração de perfil foi revertida.";
  }
  return sincronizarCloudflare(env);
}

// Atualiza a política do Access com os e-mails ativos. Sem token, devolve a orientação manual.
export async function sincronizarCloudflare(env) {
  if (!env.CLOUDFLARE_API_TOKEN) return "Salvo. Inclua ou remova o e-mail manualmente na política Equipe Tem Direito da Cloudflare.";
  const { results } = await env.DB.prepare("SELECT email FROM usuarios WHERE ativo = 1").all();
  try {
    const resp = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CONTA_CF}/access/policies/${POLITICA_CF}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Equipe Tem Direito",
        decision: "allow",
        include: results.map((r) => ({ email: { email: r.email } })),
        exclude: [],
        require: [],
      }),
    });
    const dados = await resp.json().catch(() => ({}));
    if (!resp.ok || dados.success === false) {
      const erro = (dados.errors || []).map((e) => e.message).join("; ") || `status ${resp.status}`;
      return `Salvo no sistema, mas a Cloudflare recusou a atualização (${erro}). Inclua o e-mail manualmente.`;
    }
    return `Salvo. Lista da Cloudflare atualizada com ${results.length} e-mail(s) ativo(s).`;
  } catch (e) {
    return `Salvo no sistema, mas não foi possível falar com a Cloudflare (${e.message}). Inclua o e-mail manualmente.`;
  }
}
