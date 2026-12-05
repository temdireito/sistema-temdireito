const pagina = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sistema Tem Direito</title>
<style>
  body { font-family: Aptos, Calibri, sans-serif; margin: 0; background: #F5F7FA; color: #1A2B4A; }
  header { background: #1A2B4A; color: #fff; padding: 20px 24px; border-bottom: 4px solid #E87722; }
  main { padding: 24px; max-width: 720px; }
  .card { background: #fff; border-left: 4px solid #E87722; padding: 16px 20px; }
</style>
</head>
<body>
<header><strong>Tem Direito</strong> · Sistema interno</header>
<main>
  <div class="card">
    <p><strong>Sistema em construção.</strong></p>
    <p>Esta página confirma que a publicação automática pelo GitHub está funcionando.</p>
  </div>
</main>
</body>
</html>`;

export default {
  async fetch() {
    return new Response(pagina, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  },
};
