# BI Painéis

Mostra pelo portal **nc-acesso** os painéis de BI (arquivos `.html`) da pasta do servidor
`/DATA/AppData/Fontes/15 - BI Paineis/BI - Paineis`.

- A pasta é lida a cada acesso: **arquivo novo aparece sozinho** como uma nova aba (o título vem do `<title>` do arquivo).
  Subpastas viram grupos de abas. Arquivos começando com `.` ou `~` são ignorados.
- A lista se atualiza a cada minuto; quando o arquivo aberto é regravado, aparece **"Nova versão · Recarregar"**.
- Login e permissão vêm do nc-acesso (crachá `X-Nc-Usuario`); sem ele o app responde 401.
- Painéis enviados comprimidos (gzip) e com cache por versão do arquivo.

## Primeira instalação no CasaOS

1. nc-acesso › Admin › Aplicações › **Nova**: código `bi-paineis`, nome `BI Painéis`, abrir **dentro do portal**,
   endereço interno `http://bi-paineis:3050`. Salvar e copiar a **chave da aplicação**. Dar os papéis/acessos.
2. No servidor:
   ```bash
   mkdir -p /DATA/AppData/bi-paineis && cd /DATA/AppData/bi-paineis
   # copiar docker-compose.yml deste repositório para cá
   echo "NC_CHAVE=<chave copiada>" > .env
   docker compose pull && docker compose up -d
   ```
3. Abrir pelo portal: `/a/bi-paineis/`.

Atualizações: cada push na `main` publica `ghcr.io/analistanovacintra/bi_paineis:latest` e o Watchtower troca o container.

## Variáveis

| Variável | Padrão | Uso |
|---|---|---|
| `NC_CHAVE` | — | Chave da aplicação no nc-acesso (obrigatória) |
| `PASTA` | `/paineis` | Pasta dos painéis dentro do container |
| `PORT` | `3050` | Porta interna (não é exposta; o portal fala pela rede `nova-cintra`) |
