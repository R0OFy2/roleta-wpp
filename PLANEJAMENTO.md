# Roleta WPP: planejamento

Sorteador de amigo oculto que envia automaticamente no WhatsApp de cada participante quem ele tirou.

## Decisões (confirmadas com o usuário)

| Tema | Decisão |
|---|---|
| Envio | **100% automático** desde a primeira versão |
| Integração WhatsApp | **Open source, não oficial, via QR Code**: [Baileys](https://github.com/WhiskeySockets/Baileys). Uso familiar e pontual; a sessão é apagada depois. |
| Nomes | **Únicos no grupo**, ignorando maiúsculas, acentos e espaços ("José" = "jose") |
| Telefones | **Podem repetir** (crianças usando o celular dos pais). Cada participante recebe uma mensagem separada, começando com o nome dele. |
| Lista de desejos | **Fora do escopo**: só o sorteio |
| Custo | R$ 0 (Oracle Cloud Always Free ou o próprio PC) |

## Por que Baileys

| Opção | Por que não / por que sim |
|---|---|
| API oficial (Meta Cloud API) | Cobra por mensagem iniciada pela empresa, exige conta Business e aprovação de template ❌ |
| whatsapp-web.js / WPPConnect | Rodam um Chrome inteiro (~500 MB de RAM) ⚠️ |
| **Baileys** | Conversa direto com o protocolo do WhatsApp Web via WebSocket, sem navegador, e é leve (~80 MB). Mais usado do ecossistema ✅ |

## Arquitetura

```
 Navegador do organizador
        │ HTTPS (Caddy + certificado grátis)
        ▼
 ┌─────────────── VM grátis (Oracle Always Free) ────────────────┐
 │  Node.js 22                                                   │
 │   ├─ Hono (API + painel estático, login por senha)            │
 │   ├─ Serviço: grupos, participantes, restrições, sorteio      │
 │   ├─ Fila de envio (uma mensagem a cada 3–8 s, aleatório)     │
 │   ├─ Baileys ── WebSocket ──► WhatsApp (QR Code pareado)      │
 │   └─ SQLite nativo (node:sqlite) + pasta da sessão            │
 └───────────────────────────────────────────────────────────────┘
```

Um único processo, sem banco externo e sem build de frontend.

**Hospedagem:** o Baileys precisa de uma conexão aberta o tempo todo. Planos grátis que "dormem" (Render, Koyeb) e serverless (Vercel, Cloudflare Workers) não servem. Opções:
1. **Oracle Cloud Always Free**: VM ligada 24 h, grátis para sempre. Script `deploy/instalar.sh` + HTTPS automático com `sslip.io`.
2. **Próprio PC**: `npm start` no dia do sorteio. Para uso uma vez por ano, é o mais simples.

## Sorteio (`src/sorteio.js`)

1. Monta a lista de pares proibidos: restrições manuais e, se a opção estiver ligada, pessoas com o mesmo telefone.
2. Tenta até 5.000 vezes um **ciclo único** embaralhado (A→B→C→…→A) com `crypto.randomInt`. Isso evita duplas que se tiram entre si.
3. Se as restrições impedirem um ciclo, faz **backtracking aleatório** para achar qualquer combinação válida.
4. Se não existir solução, avisa qual opção afrouxar.

## Privacidade

- O painel **nunca recebe os pares sorteados**. A lista completa só aparece se o organizador clicar em "👀 Quem tirou quem → Mostrar a lista". Outra exceção são os pares que o próprio organizador escolhe em "🎯 Escolher quem tira quem": eles saem com certeza e o resto é sorteado. A API não tem nenhum endpoint que os devolva; eles só são usados para montar a mensagem.
- Mesmo número: a opção "quem divide o mesmo número não se tira" vem ligada. Sem ela, o dono do celular veria o resultado do outro e saberia que foi tirado.
- Excluir o grupo apaga nomes e telefones; o botão "Desconectar" apaga a sessão do WhatsApp.
- Painel protegido por senha (cookie assinado, `HttpOnly`, `SameSite=Strict`).

## Robustez do envio

- Fila sequencial com intervalo aleatório (mais natural para o WhatsApp).
- Resolve o **9º dígito**: algumas contas brasileiras antigas estão registradas sem o 9, então o sistema testa as duas formas com `onWhatsApp`.
- Status por pessoa: na fila → enviando → enviado ✓ → entregue ✓✓ → lido, ou falhou (com o motivo).
- Número sem WhatsApp ou digitado errado: "Corrigir nº" e reenviar só para aquela pessoa.
- Se a conexão cair no meio, a fila para e o botão "Reenviar / retomar envio" continua de onde parou.
- Se o servidor reiniciar no meio do envio, quem estava "enviando" volta para a fila.

## Modelo de dados

```sql
grupos(id, nome, data_evento, valor, mensagem, evitar_mesmo_numero, sorteado_em, criado_em)
participantes(id, grupo_id, nome, nome_chave, telefone, sorteado_id, status, erro, msg_id, enviado_em,
              UNIQUE(grupo_id, nome_chave))       -- nome único; telefone livre
restricoes(grupo_id, de_id, para_id)
```

## API

| Método | Rota | |
|---|---|---|
| POST | `/api/login`, `/api/logout` | Senha do organizador |
| GET | `/api/whatsapp` | Estado + QR Code (imagem) |
| POST | `/api/whatsapp/sair` | Desconecta e apaga a sessão |
| GET/POST | `/api/grupos` | Lista / cria |
| GET/PUT/DELETE | `/api/grupos/:id` | Detalhes (sem pares) / edita / exclui |
| POST/PUT/DELETE | `/api/grupos/:id/participantes[/:pid]` | Participantes |
| POST/DELETE | `/api/grupos/:id/restricoes` | Restrições |
| POST | `/api/grupos/:id/sortear` | Sorteia e inicia o envio |
| POST | `/api/grupos/:id/reenviar` | Reenvia falhas ou uma pessoa |
| POST | `/api/grupos/:id/desfazer` | Desfaz o sorteio |

## Status

- [x] Sorteio com restrições e regra de mesmo número (testado)
- [x] Nome único, telefone repetido (testado)
- [x] Conexão Baileys por QR Code, envio, recibos de entrega
- [x] Painel web mobile-first
- [x] Modo fake para testar sem celular (`npm run dev`)
- [x] Script de instalação na Oracle Cloud com HTTPS
- [ ] Teste real com um celular (precisa ler o QR com o seu WhatsApp)
