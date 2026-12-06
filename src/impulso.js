// Processo parado: quando o último movimento cadastrado no sistema passa do limite de dias,
// cria uma tarefa para cobrar andamento (e-mail à vara ou balcão virtual), distribuída em rodízio
// entre estagiários e advogados (sem os administradores).
import { carregarFeriados, proximoDiaUtil } from "./pop.js";
import { registrarEvento } from "./db.js";

export const PADRAO = { impulso_ativo: "1", impulso_dias: "30", impulso_limite: "15" };

export async function lerConfig(db) {
  const { results } = await db.prepare("SELECT chave, valor FROM config").all();
  return { ...PADRAO, ...Object.fromEntries(results.map((r) => [r.chave, r.valor])) };
}

export async function salvarConfig(db, form) {
  const dias = Math.max(7, Math.min(365, Number(form.get("impulso_dias")) || 30));
  const limite = Math.max(0, Math.min(200, Number(form.get("impulso_limite")) || 0));
  const ativo = form.get("impulso_ativo") ? "1" : "0";
  const st = db.prepare("INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor");
  await db.batch([st.bind("impulso_dias", String(dias)), st.bind("impulso_limite", String(limite)), st.bind("impulso_ativo", ativo)]);
  return `Alerta de processo parado ${ativo === "1" ? `ativo: ${dias} dias sem movimento, até ${limite} tarefas por dia` : "desligado"}.`;
}

const NUM = "replace(replace(replace(COALESCE(t.processo,''),'-',''),'.',''),' ','')";

// Último movimento cadastrado no sistema, por processo: publicações, histórico, tarefas e a última movimentação importada.
export const SQL_ULTIMO = `MAX(
  COALESCE(p.ultima_mov, ''),
  COALESCE((SELECT MAX(x.data_disponibilizacao) FROM publicacoes x WHERE x.processo = p.numero), ''),
  COALESCE((SELECT MAX(substr(m.data,1,10)) FROM movimentos m WHERE m.processo = p.numero), ''),
  COALESCE((SELECT MAX(COALESCE(h.data, substr(h.criado_em,1,10))) FROM historicos h WHERE h.processo = p.numero), ''),
  COALESCE((SELECT MAX(MAX(substr(t.criada_em,1,10), COALESCE(substr(t.concluida_em,1,10),''))) FROM tarefas t WHERE ${NUM} = p.numero), ''),
  substr(p.criado_em,1,10))`;

export async function gerarTarefasImpulso(env, hoje, forcarLimite = null) {
  const db = env.DB;
  const cfg = await lerConfig(db);
  if (cfg.impulso_ativo !== "1" && forcarLimite === null) return { criadas: 0 };
  const dias = Number(cfg.impulso_dias) || 30;
  const limite = forcarLimite ?? (Number(cfg.impulso_limite) || 0);
  if (!limite) return { criadas: 0 };
  const corte = new Date(Date.parse(hoje) - dias * 86400000).toISOString().slice(0, 10);
  const { results: parados } = await db.prepare(
    `SELECT p.numero, p.numero_mascara, p.titulo, ${SQL_ULTIMO} AS ultimo FROM processos p
     WHERE COALESCE(p.status,'ativo') = 'ativo' AND COALESCE(p.tipo,'processo') = 'processo'
       AND NOT EXISTS (SELECT 1 FROM tarefas t WHERE t.tipo = 'impulso' AND ${NUM} = p.numero AND t.coluna != 'Concluída')
     GROUP BY p.numero HAVING ultimo < ? ORDER BY ultimo LIMIT ?`
  ).bind(corte, limite).all();
  if (!parados.length) return { criadas: 0 };

  // Rodízio: estagiários e advogados ativos, começando por quem tem menos tarefas de impulso abertas.
  const { results: equipe } = await db.prepare(
    `SELECT u.email, (SELECT COUNT(*) FROM tarefas t WHERE t.responsavel = u.email AND t.tipo = 'impulso' AND t.coluna != 'Concluída') abertas,
       (SELECT COUNT(*) FROM tarefas t WHERE t.responsavel = u.email AND t.coluna NOT IN ('Protocolado','Distribuída','Realizada','Realizado','Concluída')) total
     FROM usuarios u WHERE u.ativo = 1 AND u.papel IN ('estagiario', 'advogado') ORDER BY abertas, total, u.email`
  ).all();
  if (!equipe.length) return { criadas: 0, aviso: "Sem estagiários ou advogados ativos para o rodízio." };
  const feriados = await carregarFeriados(db);
  const prazo = proximoDiaUtil(hoje, feriados, false);
  const ins = db.prepare("INSERT INTO tarefa_itens (tarefa_id, tipo, texto, criado_por) VALUES (?, 'checklist', ?, 'sistema')");
  let i = 0;
  for (const p of parados) {
    const quem = equipe[i % equipe.length].email;
    i++;
    const n = Math.floor((Date.parse(hoje) - Date.parse(p.ultimo)) / 86400000);
    const r = await db.prepare(
      `INSERT INTO tarefas (quadro, coluna, titulo, peca, processo, responsavel, prazo_interno, observacoes, criada_por, tipo)
       VALUES ('tarefas', 'A fazer', ?, ?, ?, ?, ?, ?, 'sistema', 'impulso')`
    ).bind(`Processo parado há ${n} dias · ${p.numero_mascara || p.numero}`, `Cobrar andamento: processo parado há ${n} dias`, p.numero_mascara || p.numero, quem, prazo,
      `Último movimento cadastrado no sistema em ${p.ultimo.split("-").reverse().join("/")}. Verificar o andamento e pedir impulso à vara (e-mail ou balcão virtual).`).run();
    const id = r.meta.last_row_id;
    await db.batch([
      ins.bind(id, "Conferir o andamento no sistema do tribunal"),
      ins.bind(id, "Enviar e-mail à vara/cartório ou agendar atendimento no balcão virtual"),
      ins.bind(id, "Registrar a providência no histórico da pasta"),
    ]);
    await registrarEvento(db, id, "sistema", "criada", null, "A fazer");
  }
  return { criadas: parados.length };
}
