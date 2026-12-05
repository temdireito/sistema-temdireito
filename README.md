# Sistema Tem Direito

Sistema interno do escritório Tem Direito Soluções Jurídicas para captura de publicações, controle de prazos, gestão de processos e produtividade da equipe.

## Escopo

| Módulo | O que faz |
|---|---|
| Publicações | Captura diária no DJEN pelo nome CHARLYSON DIEGO SOUSA CUTRIM e pela OAB/SP 403.348, com resumo, etiquetas e prazo sugerido |
| Kanban | Tarefas por publicação ou manuais: a fazer, em andamento, revisão, protocolado |
| Agenda | Prazos fatais, prazos internos e audiências |
| Processos e casos | Processo principal com incidentes vinculados (agravos, apelação, cumprimentos, execuções) e resumo consolidado |
| Monitoramento | Movimentações dos processos ativos pela API pública do DataJud |
| Indicadores | Produtividade dos estagiários por peças, tarefas, pontos, retrabalho e folga de prazo |

Fora do escopo: financeiro e protocolo automático.

## Regras fixas

- Prazo calculado pelo sistema é sempre sugerido e precisa de conferência do advogado.
- Vínculo entre processos sem menção expressa ao número de origem entra na fila "vínculos a confirmar".
- Minutas são geradas sob demanda e não citam jurisprudência fora da base do escritório.
- Nenhuma senha, certificado digital ou código de autenticação fica no sistema ou no código.
- Chaves de API ficam apenas como segredos na Cloudflare, nunca no repositório.

## Infraestrutura prevista

- Cloudflare Workers (plano pago): site, rotinas agendadas e banco D1.
- API da Anthropic: Haiku para resumos e etiquetas, Sonnet para minutas.
- Fontes públicas: DJEN (comunicações) e DataJud (movimentações).
