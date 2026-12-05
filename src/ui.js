// Layout e utilidades de HTML. Paleta Tem Direito: azul #1A2B4A, laranja #E87722, alerta #CC3300.

export function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const CSS = `
*{box-sizing:border-box}
body{font-family:Aptos,Calibri,Arial,sans-serif;margin:0;background:#F5F7FA;color:#1A2B4A;font-size:15px}
header{background:#1A2B4A;color:#fff;padding:12px 20px;border-bottom:4px solid #E87722;display:flex;gap:20px;align-items:center;flex-wrap:wrap}
header a{color:#fff;text-decoration:none;opacity:.85}
header a.ativo,header a:hover{opacity:1;border-bottom:2px solid #E87722}
header .usuario{margin-left:auto;font-size:13px;opacity:.85}
main{padding:20px;max-width:1400px;margin:0 auto}
h1{font-size:22px;margin:0 0 12px}
.aviso{background:#EBF3FB;border:1px solid #1A2B4A;padding:10px 14px;margin-bottom:14px}
.alerta{background:#FFF5F5;border:2px double #CC3300;color:#CC3300;padding:8px 12px;margin:8px 0;font-weight:bold}
.card{background:#fff;border-left:4px solid #E87722;padding:14px 16px;margin-bottom:12px}
.card.sigiloso{border-left-color:#CC3300}
.meta{font-size:13px;color:#4a5a74;margin-bottom:6px}
.tag{display:inline-block;background:#1A2B4A;color:#fff;font-size:12px;padding:2px 8px;border-radius:10px;margin:2px 4px 2px 0}
.tag.laranja{background:#E87722}
.tag.vermelha{background:#CC3300}
details summary{cursor:pointer;color:#1A2B4A;font-size:13px;margin-top:6px}
pre{white-space:pre-wrap;font-family:inherit;font-size:13px;background:#F5F7FA;padding:10px;max-height:320px;overflow:auto}
form.linha{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-top:10px}
label{font-size:12px;display:flex;flex-direction:column;gap:3px}
select,input{font:inherit;padding:6px 8px;border:1px solid #c8d0dc;border-radius:4px;background:#fff}
button{font:inherit;padding:7px 14px;border:0;border-radius:4px;background:#1A2B4A;color:#fff;cursor:pointer}
button.laranja{background:#E87722}
button.claro{background:#e4e8ef;color:#1A2B4A}
.filtros{display:flex;gap:10px;margin-bottom:14px;flex-wrap:wrap;align-items:center}
.filtros a{padding:6px 12px;background:#e4e8ef;color:#1A2B4A;text-decoration:none;border-radius:4px}
.filtros a.ativo{background:#1A2B4A;color:#fff}
.kanban{display:grid;gap:12px;align-items:start}
.coluna{background:#e9edf3;padding:10px;min-height:200px}
.coluna h2{font-size:15px;margin:0 0 10px;display:flex;justify-content:space-between}
.tarefa{background:#fff;padding:10px;margin-bottom:8px;border-left:4px solid #1A2B4A;font-size:14px}
.tarefa.atrasada{border-left-color:#CC3300}
.tarefa.hoje{border-left-color:#E87722}
.tarefa .acoes{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}
.tarefa .acoes form{margin:0}
.tarefa .acoes button{padding:4px 8px;font-size:12px}
.vazio{color:#6b7a90;font-style:italic}
@media (max-width:900px){.kanban{grid-template-columns:1fr!important}}
`;

export function pagina({ titulo, usuario, ativo, corpo }) {
  const link = (href, nome, chave) =>
    `<a href="${href}" class="${ativo === chave ? "ativo" : ""}">${nome}</a>`;
  return new Response(
    `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)} · Tem Direito</title><style>${CSS}</style></head><body>
<header><strong>Tem Direito</strong>
${link("/publicacoes", "Publicações", "publicacoes")}
${link("/kanban?quadro=prazos", "Prazos", "prazos")}
${link("/kanban?quadro=iniciais", "Iniciais", "iniciais")}
${link("/kanban?quadro=audiencias", "Audiências", "audiencias")}
<span class="usuario">${usuario ? esc(usuario.nome) + " · " + (usuario.papel === "admin" ? "administrador" : "estagiário") : ""}</span>
</header><main>${corpo}</main></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } }
  );
}

export function paginaErro(mensagem, status = 403) {
  return new Response(
    `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Acesso</title><style>${CSS}</style></head>
<body><header><strong>Tem Direito</strong></header><main><div class="alerta">${esc(mensagem)}</div></main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } }
  );
}

export function redirecionar(url) {
  return new Response(null, { status: 303, headers: { Location: url } });
}
