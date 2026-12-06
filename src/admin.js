import { SISTEMAS, segredosConfigurados } from "./eproc.js";
// Administração: equipe, perfis e liberação do login na Cloudflare.
import { esc } from "./ui.js";
import { listarPecas } from "./pop.js";
import { lerConfig } from "./impulso.js";
import { CORES_ETIQUETA, listarEtiquetas, normalizarEtiqueta } from "./processos.js";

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

  const etiquetas = await listarEtiquetas(env.DB);
  const usos = Object.fromEntries(
    await Promise.all(etiquetas.map(async (e) => [e.nome, (await env.DB.prepare("SELECT COUNT(*) AS n FROM processos WHERE etiquetas LIKE ?").bind(`%"${e.nome}"%`).first())?.n || 0]))
  );
  const blocoEtiquetas = `<div class="painel"><h2>Etiquetas</h2><div class="sub">Crie, renomeie, mude a cor ou exclua. A IA passa a considerar as etiquetas novas</div>
    ${etiquetas.map((e) => `<form class="linha" method="post" action="/admin/etiqueta" style="margin:0;padding:6px 0;border-bottom:1px solid #f0ece4">
        <input type="hidden" name="original" value="${esc(e.nome)}">
        <label style="flex:1">Nome<input name="nome" value="${esc(e.nome)}"></label>
        <label>Cor<select name="cor">${Object.entries(CORES_ETIQUETA).map(([k, v]) => `<option value="${k}" ${k === e.cor ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        <span class="meta" style="align-self:center">${usos[e.nome]} processo(s)</span>
        <button class="claro" name="acao" value="salvar">Salvar</button>
        <button class="claro" name="acao" value="excluir" style="color:var(--alerta)">Excluir</button>
      </form>`).join("")}
    <form class="linha" method="post" action="/admin/etiqueta">
      <label style="flex:1">Nova etiqueta<input name="nome" required></label>
      <label>Cor<select name="cor">${Object.entries(CORES_ETIQUETA).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
      <button class="ocre" name="acao" value="criar">Criar</button>
    </form></div>`;
  const pecas = await listarPecas(env.DB, true);
  const cfg = await lerConfig(env.DB);
  const ultDj = await env.DB.prepare("SELECT * FROM execucoes WHERE origem = 'datajud' ORDER BY id DESC LIMIT 1").first().catch(() => null);
  const totMov = await env.DB.prepare("SELECT COUNT(*) n, COUNT(DISTINCT processo) p FROM movimentos").first().catch(() => null);
  const blocoDataJud = `<div class="painel" id="datajud"><h2>Andamentos automáticos (DataJud/CNJ)</h2>
    <div class="sub">Todo dia útil, depois da captura do DJEN, o sistema consulta os andamentos de até 200 processos ativos na API Pública do DataJud (começando pelos consultados há mais tempo) e os coloca no histórico da pasta com o ícone ☁️. Processos sigilosos não aparecem no DataJud. ${totMov ? `Hoje: ${totMov.n} andamentos em ${totMov.p} processos.` : ""} ${ultDj ? `Última rodada: ${esc(String(ultDj.inicio).slice(0, 16))} UTC · ${esc(ultDj.resultado)}` : ""}</div>
    <form class="linha" method="post" action="/admin/datajud">
      <label style="flex:1">Nova chave pública do DataJud (só se o CNJ trocar; deixe vazio para manter)<input name="chave" placeholder="cole aqui a chave divulgada no datajud-wiki do CNJ"></label>
      <button class="claro">Salvar</button><button class="ocre" name="rodar" value="1">Atualizar 40 processos agora</button>
    </form></div>`;
  const pendEproc = await env.DB.prepare("SELECT COUNT(*) n, SUM(CASE WHEN status='nova' THEN 1 ELSE 0 END) abertas FROM publicacoes WHERE id LIKE 'eproc:%'").first().catch(() => null);
  const blocoTribunais = `<div class="painel" id="tribunais"><h2>Tribunais com login do advogado</h2>
    <div class="sub">A rotina lê a lista de intimações pendentes (antes da publicação no DJEN) e cria um item ☁️ em Publicações para cada uma. Só lista: nunca aciona "Abrir Prazo" nem abre documento. Login, senha e semente do 2FA ficam como segredos na Cloudflare, cadastrados por você. ${pendEproc ? `Capturadas até agora: ${pendEproc.n || 0} (${pendEproc.abertas || 0} a tratar).` : ""}</div>
    <table class="tab"><tr><th>Sistema</th><th>Segredos na Cloudflare</th><th>Situação</th></tr>
    ${SISTEMAS.map((x) => `<tr><td>${esc(x.nome)}</td><td>${x.segredos.length ? x.segredos.map((n) => `<code>${n}</code> ${env[n] ? "✔" : "✗"}`).join("<br>") : "a definir"}</td><td>${x.pronto ? (segredosConfigurados(env, x) ? "ativo" : "aguardando segredos") : "em construção"}</td></tr>`).join("")}
    </table>
    <form class="linha" method="post" action="/admin/eproc-lista" enctype="multipart/form-data" style="margin-top:10px">
      <label style="flex:1">Enquanto o login automático não fica pronto: no eproc, abra "Processos pendentes de citação/intimação", salve a página (Ctrl+S, "somente HTML") e envie aqui<input type="file" name="arquivo" accept=".html,.htm" required></label>
      <select name="grau"><option>1º grau</option><option>2º grau</option></select>
      <button class="ocre">Importar pendentes</button>
    </form></div>`;
  const blocoImpulso = `<div class="painel" id="impulso"><h2>Alerta de processo parado</h2>
    <div class="sub">Todo dia útil, após a captura do DJEN, o sistema procura processos ativos cujo último movimento cadastrado (publicação, histórico, tarefa ou importação) passou do limite, e cria uma tarefa de cobrar andamento no quadro Tarefas, em rodízio entre estagiários e advogados (sem os administradores), com prazo no próximo dia útil.</div>
    <form class="linha" method="post" action="/admin/impulso">
      <label style="flex-direction:row;align-items:center;gap:4px"><input type="checkbox" name="impulso_ativo" value="1" ${cfg.impulso_ativo === "1" ? "checked" : ""}>Ativo</label>
      <label>Dias sem movimento<input type="number" name="impulso_dias" min="7" max="365" value="${esc(cfg.impulso_dias)}" style="width:90px"></label>
      <label>Máximo de tarefas por dia<input type="number" name="impulso_limite" min="0" max="200" value="${esc(cfg.impulso_limite)}" style="width:90px"></label>
      <button class="claro">Salvar</button>
      <button class="ocre" name="rodar" value="1">Salvar e gerar agora</button>
    </form></div>`;
  const ativosU = results.filter((u) => u.ativo);
  const optResp = (sel) => { const v = String(sel || "").split(",").map((x) => x.trim());
    return `<option value="leitor" ${v.includes("leitor") ? "selected" : ""}>Quem confirmou a publicação</option>${ativosU
    .map((u) => `<option value="${esc(u.email)}" ${v.includes(u.email) ? "selected" : ""}>${esc(u.nome)}</option>`).join("")}`; };
  const pendentes = pecas.filter((x) => x.pendente).length;
  const blocoPecas = `<div class="painel" id="pecas"><h2>Peças e providências dos prazos</h2>
    <div class="sub">Lista usada na confirmação das publicações e pela IA. Com mais de um responsável fixo, o sistema sugere quem tem menos prazos abertos; quem lê a publicação pode trocar. ${pendentes ? `<strong style="color:var(--alerta)">${pendentes} em suspenso</strong>, aguardando responsável e prazo do POP.` : ""}</div>
    ${pecas.map((x) => `<form class="linha" method="post" action="/admin/peca" style="margin:0;padding:6px 0;border-bottom:1px solid var(--linha);${x.ativo ? "" : "opacity:.5"}">
        <input type="hidden" name="original" value="${esc(x.nome)}">
        <label style="flex:1 1 240px">Peça<input name="nome" value="${esc(x.nome)}" required></label>
        <label title="Segure Ctrl para marcar mais de um">Responsáveis fixos<select name="responsavel" multiple size="3">${optResp(x.responsavel)}</select></label>
        <label style="width:110px">Prazo (dias úteis)<input type="number" min="0" max="60" name="dias" value="${x.dias ?? ""}" placeholder="informar"></label>
        <label style="flex-direction:row;align-items:center;gap:4px"><input type="checkbox" name="validacao" value="1" ${x.validacao ? "checked" : ""}>Valida Dr. Diego</label>
        <label style="flex-direction:row;align-items:center;gap:4px" title="Cria a atividade de cálculo atualizado e o checklist de custas do principal e dos incidentes"><input type="checkbox" name="exige_calculo" value="1" ${x.exige_calculo ? "checked" : ""}>Exige cálculo</label>
        ${x.pendente ? '<span class="tag vermelha">em suspenso</span>' : ""}
        <button class="claro" name="acao" value="salvar">Salvar</button>
        <button class="claro" name="acao" value="${x.ativo ? "desativar" : "ativar"}">${x.ativo ? "Desativar" : "Reativar"}</button>
      </form>`).join("")}
    <form class="linha" method="post" action="/admin/peca" style="margin-top:10px">
      <label style="flex:1">Nova peça ou providência<input name="nome" required placeholder="Ex.: Pedido de desconsideração da personalidade jurídica"></label>
      <label title="Segure Ctrl para marcar mais de um">Responsáveis fixos<select name="responsavel" multiple size="3">${optResp("leitor")}</select></label>
      <label style="width:110px">Prazo (dias úteis)<input type="number" min="0" max="60" name="dias"></label>
      <label style="flex-direction:row;align-items:center;gap:4px"><input type="checkbox" name="validacao" value="1" checked>Valida Dr. Diego</label>
      <label style="flex-direction:row;align-items:center;gap:4px"><input type="checkbox" name="exige_calculo" value="1">Exige cálculo</label>
      <button class="ocre" name="acao" value="criar">Incluir</button>
    </form></div>`;
  return `${msg ? `<div class="aviso" style="white-space:pre-line">${esc(msg)}</div>` : ""}
    <div class="painel"><h2>Importar processos do Astrea</h2><div class="sub">Envie a planilha "Processo.xlsx" exportada do Astrea. Pode reenviar: processos já cadastrados são completados, sem duplicar.</div>
      <form class="linha" method="post" action="/admin/importar-astrea" enctype="multipart/form-data">
        <label style="flex:1">Planilha (.xlsx)<input type="file" name="arquivo" accept=".xlsx" required></label>
        <button class="ocre">Importar</button></form></div>
    ${blocoPecas}
    ${blocoImpulso}
    ${blocoDataJud}
    ${blocoTribunais}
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
    </div>
    ${blocoEtiquetas}`;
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

export async function salvarEtiquetaAdmin(env, form) {
  const acao = String(form.get("acao") || "");
  const nome = normalizarEtiqueta(form.get("nome"));
  const original = normalizarEtiqueta(form.get("original"));
  const cor = CORES_ETIQUETA[form.get("cor")] ? String(form.get("cor")) : "padrao";
  if (acao === "criar") {
    if (!nome) return "Informe o nome da etiqueta.";
    await env.DB.prepare("INSERT OR IGNORE INTO etiquetas (nome, cor) VALUES (?, ?)").bind(nome, cor).run();
    return `Etiqueta "${nome}" criada.`;
  }
  if (!original) return "Etiqueta não encontrada.";
  const { results } = await env.DB.prepare("SELECT numero, etiquetas FROM processos WHERE etiquetas LIKE ?").bind(`%"${original}"%`).all();
  const trocar = (fn) =>
    results.map((p) => {
      const lista = JSON.parse(p.etiquetas || "[]");
      return env.DB.prepare("UPDATE processos SET etiquetas = ? WHERE numero = ?").bind(JSON.stringify([...new Set(fn(lista))]), p.numero);
    });
  if (acao === "excluir") {
    await env.DB.batch([env.DB.prepare("DELETE FROM etiquetas WHERE nome = ?").bind(original), ...trocar((l) => l.filter((e) => e !== original))]);
    return `Etiqueta "${original}" excluída e retirada de ${results.length} processo(s).`;
  }
  if (!nome) return "Informe o nome da etiqueta.";
  if (nome !== original) {
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO etiquetas (nome, cor) VALUES (?, ?)").bind(nome, cor),
      env.DB.prepare("DELETE FROM etiquetas WHERE nome = ?").bind(original),
      ...trocar((l) => l.map((e) => (e === original ? nome : e))),
    ]);
  }
  await env.DB.prepare("UPDATE etiquetas SET cor = ? WHERE nome = ?").bind(cor, nome).run();
  return `Etiqueta "${nome}" salva.`;
}

export async function salvarPeca(env, form, usuario) {
  const acao = String(form.get("acao") || "");
  const nome = String(form.get("nome") || "").trim().slice(0, 120);
  const original = String(form.get("original") || "");
  const diasTxt = String(form.get("dias") || "").trim();
  const dias = /^\d+$/.test(diasTxt) ? Number(diasTxt) : null;
  const resp = form.getAll("responsavel").map(String).filter(Boolean).join(",") || "leitor";
  const validacao = form.get("validacao") ? 1 : 0;
  const calculo = form.get("exige_calculo") ? 1 : 0;
  if (acao === "criar") {
    if (!nome) return "Informe o nome da peça.";
    await env.DB.prepare("INSERT OR IGNORE INTO pecas (nome, responsavel, dias, validacao, pendente, criado_por, exige_calculo) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(nome, resp, dias, validacao, dias === null ? 1 : 0, usuario.email, calculo).run();
    return `Peça "${nome}" incluída${dias === null ? " (em suspenso até definir o prazo)" : ""}.`;
  }
  if (acao === "ativar" || acao === "desativar") {
    await env.DB.prepare("UPDATE pecas SET ativo = ? WHERE nome = ?").bind(acao === "ativar" ? 1 : 0, original).run();
    return `Peça "${original}" ${acao === "ativar" ? "reativada" : "desativada"}.`;
  }
  if (!nome) return "Informe o nome da peça.";
  // Prazo definido tira a peça do suspenso; a pessoa pode deixar sem prazo de propósito (prazo informado manualmente).
  await env.DB.prepare("UPDATE pecas SET nome = ?, responsavel = ?, dias = ?, validacao = ?, exige_calculo = ?, pendente = 0 WHERE nome = ?")
    .bind(nome, resp, dias, validacao, calculo, original).run();
  if (nome !== original) await env.DB.prepare("UPDATE tarefas SET peca = ? WHERE peca = ?").bind(nome, original).run();
  return `Peça "${nome}" salva.`;
}
