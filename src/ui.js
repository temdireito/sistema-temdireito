// Layout e utilidades de HTML.
// Identidade visual Tem Direito (Código das cores, Manual de Identidade Visual):
// Azul Marinho #083343 · Cinza-azulado #788887 · Laranja Ocre #DE8D31 · Off White #F0E5CE · Roxo #5B189B
// Fontes: Ubuntu (corpo), EB Garamond itálico (subtítulos). YU Gothic (títulos) não existe para web: usamos Ubuntu Medium.
import { LOGO } from "./logo.js";
import { rotuloPerfil } from "./admin.js";

export function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const CSS = `
:root{--azul:#083343;--azul2:#0d4459;--cinza:#788887;--ocre:#DE8D31;--off:#F0E5CE;--roxo:#5B189B;--alerta:#C0392B;--fundo:#F6F4EF;--linha:#E3DED3}
*{box-sizing:border-box}
body{font-family:Ubuntu,Calibri,Arial,sans-serif;font-weight:300;margin:0;background:var(--fundo);color:var(--azul);font-size:15px;display:flex;min-height:100vh}
strong,b,h1,h2,h3,button,.num{font-weight:500}
a{color:var(--azul)}
nav.lateral{width:232px;flex-shrink:0;background:var(--azul);color:#fff;display:flex;flex-direction:column;position:sticky;top:0;height:100vh}
nav.lateral .logo{padding:22px 18px 18px;border-bottom:1px solid rgba(255,255,255,.08)}
nav.lateral .logo img{width:180px;display:block}
nav.lateral a{display:flex;align-items:center;gap:10px;padding:11px 20px;color:#dfe7ea;text-decoration:none;font-size:14px;border-left:3px solid transparent}
nav.lateral a:hover{background:var(--azul2);color:#fff}
nav.lateral a.ativo{background:var(--azul2);color:#fff;border-left-color:var(--ocre);font-weight:500}
nav.lateral .secao{padding:16px 20px 6px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--cinza)}
nav.lateral .badge{margin-left:auto;background:var(--alerta);color:#fff;font-size:11px;border-radius:9px;padding:1px 7px;font-weight:500}
nav.lateral .rodape{margin-top:auto;padding:16px 20px;font-size:12px;color:#b9c6cb;border-top:1px solid rgba(255,255,255,.08)}
.conteudo{flex:1;min-width:0;display:flex;flex-direction:column}
.topo{background:#fff;border-bottom:1px solid var(--linha);padding:14px 28px;display:flex;align-items:center;gap:16px}
.topo h1{font-size:22px;margin:0}
.topo .sub{font-family:"EB Garamond",Garamond,serif;font-style:italic;color:var(--cinza);font-size:17px}
main{padding:24px 28px;max-width:1500px;width:100%}
.aviso{background:#fff;border-left:4px solid var(--azul);padding:10px 14px;margin-bottom:16px;font-size:14px}
.alerta{background:#FDF1EF;border:2px double var(--alerta);color:var(--alerta);padding:8px 12px;margin:8px 0;font-weight:500}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;margin-bottom:22px}
.kpi{background:#fff;border-radius:10px;padding:16px 18px;border:1px solid var(--linha)}
.kpi .num{font-size:32px;line-height:1.1}
.kpi .rot{font-size:13px;color:var(--cinza);margin-top:4px}
.kpi.vermelho .num{color:var(--alerta)}
.kpi.ocre .num{color:var(--ocre)}
.kpi.roxo .num{color:var(--roxo)}
.grade{display:grid;grid-template-columns:1.2fr 1fr;gap:18px}
.painel{background:#fff;border-radius:10px;border:1px solid var(--linha);padding:16px 18px;margin-bottom:18px}
.painel h2{font-size:16px;margin:0 0 4px}
.painel .sub{font-family:"EB Garamond",Garamond,serif;font-style:italic;color:var(--cinza);font-size:15px;margin-bottom:12px}
table{width:100%;border-collapse:collapse;font-size:14px}
th{text-align:left;font-weight:500;color:var(--cinza);font-size:12px;text-transform:uppercase;letter-spacing:.04em;padding:8px 6px;border-bottom:1px solid var(--linha)}
td{padding:9px 6px;border-bottom:1px solid #f0ece4;vertical-align:top}
td.n{text-align:right;font-weight:500}
td.n.verm{color:var(--alerta)}
.barra{height:8px;background:#efeae0;border-radius:4px;overflow:hidden;display:flex;min-width:80px}
.barra span{display:block;height:100%}
.item{padding:10px 0;border-bottom:1px solid #f0ece4;font-size:14px}
.item:last-child{border-bottom:0}
.item .quando{color:var(--cinza);font-size:12px}
.item.atrasada{border-left:3px solid var(--alerta);padding-left:10px}
.item.hoje{border-left:3px solid var(--ocre);padding-left:10px}
.card{background:#fff;border-radius:10px;border:1px solid var(--linha);border-left:4px solid var(--ocre);padding:14px 16px;margin-bottom:12px}
.card.sigiloso{border-left-color:var(--alerta)}
.meta{font-size:13px;color:var(--cinza);margin-bottom:6px}
.tag{display:inline-block;background:var(--off);color:var(--azul);font-size:12px;padding:2px 9px;border-radius:10px;margin:2px 4px 2px 0;font-weight:500}
.tag.ocre{background:var(--ocre);color:#fff}
.tag.vermelha{background:var(--alerta);color:#fff}
.tag.roxo{background:var(--roxo);color:#fff}
details summary{cursor:pointer;color:var(--azul);font-size:13px;margin-top:6px}
pre{white-space:pre-wrap;font-family:inherit;font-size:13px;background:var(--fundo);padding:10px;max-height:320px;overflow:auto;border-radius:6px}
form.linha{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-top:10px}
label{font-size:12px;display:flex;flex-direction:column;gap:3px;color:var(--cinza)}
select,input{font:inherit;font-weight:400;padding:7px 9px;border:1px solid var(--linha);border-radius:6px;background:#fff;color:var(--azul)}
button{font:inherit;padding:8px 15px;border:0;border-radius:6px;background:var(--azul);color:#fff;cursor:pointer}
button.ocre{background:var(--ocre)}
button.claro{background:var(--off);color:var(--azul)}
.filtros{display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap;align-items:center}
.filtros a{padding:7px 13px;background:#fff;border:1px solid var(--linha);color:var(--azul);text-decoration:none;border-radius:6px;font-size:14px}
.filtros a.ativo{background:var(--azul);color:#fff;border-color:var(--azul)}
.kanban{display:grid;gap:14px;align-items:start;overflow-x:auto}
.coluna{background:#ECE8DF;border-radius:12px;padding:12px;min-height:240px}
.coluna:first-child{background:#F7E3C8}
.coluna h2{font-size:14px;margin:0 0 12px;display:flex;justify-content:space-between;align-items:center}
.coluna h2 span{background:var(--azul);color:#fff;border-radius:10px;font-size:12px;padding:1px 8px}
.tarefa{background:#fff;border-radius:8px;padding:11px 12px;margin-bottom:9px;border-left:4px solid var(--cinza);font-size:14px;box-shadow:0 1px 2px rgba(8,51,67,.06)}
.tarefa.atrasada{border-left-color:var(--alerta)}
.tarefa.hoje{border-left-color:var(--ocre)}
.tarefa .acoes{display:flex;gap:6px;margin-top:8px;flex-wrap:wrap}
.tarefa .acoes form{margin:0}
.tarefa .acoes button{padding:4px 9px;font-size:12px}
.vazio{color:var(--cinza);font-style:italic;font-size:14px}
@media (max-width:1000px){body{flex-direction:column}nav.lateral{width:100%;height:auto;position:static}.grade{grid-template-columns:1fr}.kanban{grid-template-columns:1fr!important}}
`;

const ICONES = {
  inicio: "▦", publicacoes: "▤", processos: "▣", clientes: "◉", agenda: "▥", admin: "⚙", prazos: "◫", iniciais: "✎", audiencias: "◷", tarefas: "☑", indicadores: "▲", jurisprudencia: "⚖", conta: "⚙",
};

// Página compacta, sem menu, para abrir dentro da janela sobreposta.
export function paginaModal({ titulo, corpo }) {
  return new Response(
    `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<link href="https://fonts.googleapis.com/css2?family=EB+Garamond:ital@1&family=Ubuntu:wght@300;400;500&display=swap" rel="stylesheet">
<style>${CSS}body{display:block;background:#fff}main{padding:18px 22px}</style></head><body>
<main>${titulo ? `<h1 style="font-size:20px;margin:0 0 12px">${esc(titulo)}</h1>` : ""}${corpo}</main></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } }
  );
}

// Registro de tempo de uso: 1 minuto a cada 60 s com a aba visível e alguma interação nos últimos 2 minutos.
const SCRIPT_USO = `<script>(function(){var ult=Date.now();["mousemove","keydown","click","scroll","touchstart"].forEach(function(e){addEventListener(e,function(){ult=Date.now()},{passive:true})});
setInterval(function(){if(document.visibilityState==="visible"&&Date.now()-ult<120000){fetch("/uso",{method:"POST",keepalive:true}).catch(function(){})}},60000);})();</script>`;

const SCRIPT_MODAL = `<dialog id="janela" style="border:0;border-radius:12px;padding:0;width:min(920px,94vw);height:min(86vh,900px);box-shadow:0 20px 60px rgba(8,51,67,.35)">
<div style="display:flex;justify-content:flex-end;padding:6px 8px;background:var(--azul)"><button type="button" onclick="document.getElementById('janela').close()" style="padding:4px 12px">Fechar ✕</button></div>
<iframe id="janela-frame" allow="clipboard-write" style="border:0;width:100%;height:calc(100% - 40px)"></iframe></dialog>
<script>
document.addEventListener("click",function(e){var a=e.target.closest("a[href^='/tarefas/']");if(!a||a.target||e.ctrlKey||e.metaKey)return;e.preventDefault();
var u=a.getAttribute("href");document.getElementById("janela-frame").src=u+(u.indexOf("?")>-1?"&":"?")+"modal=1";document.getElementById("janela").showModal();});
document.getElementById("janela").addEventListener("close",function(){document.getElementById("janela-frame").src="about:blank";location.reload();});
</script>`;

export function pagina({ titulo, subtitulo = "", usuario, ativo, corpo, contadores = {} }) {
  const link = (href, nome, chave, badge) =>
    `<a href="${href}" class="${ativo === chave ? "ativo" : ""}"><span>${ICONES[chave] || ""}</span>${nome}${
      badge ? `<span class="badge">${badge}</span>` : ""
    }</a>`;
  return new Response(
    `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)} · Tem Direito</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=EB+Garamond:ital@1&family=Ubuntu:wght@300;400;500&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>
<nav class="lateral">
  <div class="logo"><img src="${LOGO}" alt="Tem Direito Soluções Jurídicas"></div>
  ${link("/", "Área de trabalho", "inicio")}
  ${link("/agenda", "Agenda", "agenda")}
  ${link("/indicadores", "Indicadores", "indicadores")}
  ${link("/jurisprudencia", "Jurisprudência", "jurisprudencia")}
  ${link("/publicacoes", "Publicações", "publicacoes", contadores.publicacoes)}
  ${link("/processos", "Processos e casos", "processos")}
  ${link("/clientes", "Clientes", "clientes")}
  <div class="secao">Gestão kanban</div>
  ${link("/kanban?quadro=prazos", "Prazos", "prazos", contadores.atrasadas)}
  ${link("/kanban?quadro=iniciais", "Iniciais", "iniciais")}
  ${link("/kanban?quadro=audiencias", "Audiências", "audiencias")}
  ${link("/kanban?quadro=tarefas", "Tarefas", "tarefas")}
  ${usuario?.papel === "admin" ? `<div class="secao">Escritório</div>${link("/admin", "Administração", "admin")}` : ""}
  <div class="rodape">${usuario ? `<a href="/conta" style="color:#fff;text-decoration:none">⚙️ ${esc(usuario.nome)}</a><br>${esc(rotuloPerfil(usuario.papel))}
    <div style="margin-top:8px;display:flex;gap:10px"><a href="/conta" style="color:#b9c6cb">Minha conta</a><a href="/cdn-cgi/access/logout" style="color:var(--ocre)">Sair</a></div>` : ""}</div>
</nav>
<div class="conteudo">
  <div class="topo"><h1>${esc(titulo)}</h1>${subtitulo ? `<span class="sub">${esc(subtitulo)}</span>` : ""}</div>
  <main>${corpo}</main>
</div>${SCRIPT_MODAL}${SCRIPT_USO}</body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } }
  );
}

export function paginaErro(mensagem, status = 403) {
  return new Response(
    `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Acesso</title><style>${CSS}</style></head>
<body><div class="conteudo"><main><div class="alerta">${esc(mensagem)}</div><p><a href="/">Voltar à área de trabalho</a></p></main></div></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } }
  );
}

export function redirecionar(url) {
  return new Response(null, { status: 303, headers: { Location: url } });
}
