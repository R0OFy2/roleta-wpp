# Roleta WPP: sorteador de amigo oculto com WhatsApp

Planejamento do sistema. Requisitos: **custo zero**, **hospedagem gratuita** e **envio fácil pelo WhatsApp**.

---

## 1. Objetivo

O organizador cadastra os participantes (nome + WhatsApp), clica em **Sortear**, e cada pessoa recebe no WhatsApp uma mensagem dizendo quem ela tirou. **Nem o organizador fica sabendo dos pares.**

## 2. Requisitos

### Funcionais
| # | Requisito | Fase |
|---|-----------|------|
| RF1 | Cadastrar grupo (nome do evento, data, valor sugerido do presente) | 1 |
| RF2 | Adicionar/remover participantes (nome + telefone com DDD) | 1 |
| RF3 | Sortear sem ninguém tirar a si mesmo | 1 |
| RF4 | Restrições: "fulano não pode tirar ciclano" (ex.: casais) | 1 |
| RF5 | Enviar o resultado de cada um pelo WhatsApp | 1 |
| RF6 | Resultado secreto: o organizador não vê os pares | 1 |
| RF7 | Página de revelação ("Você tirou... 🎁") com animação de roleta | 1 |
| RF8 | Lista de desejos de cada participante | 2 |
| RF9 | Painel mostrando quem já abriu o link (sem mostrar o par) | 2 |
| RF10 | Envio 100% automático (sem clicar em cada pessoa) | 3 |

### Não funcionais
- **R$ 0,00** para hospedar e para enviar mensagens.
- Funciona no celular (a maioria vai abrir pelo WhatsApp).
- Sem cadastro/login para os participantes.
- Sem guardar dados sensíveis desnecessários (telefone só pelo tempo necessário).

---

## 3. Opções de integração com o WhatsApp

Esta é a decisão central do projeto. Avaliei as quatro opções viáveis:

| Opção | Custo | Facilidade | Automático? | Risco | Veredito |
|-------|-------|-----------|-------------|-------|----------|
| **A. Links `wa.me` (click-to-chat)** | Grátis sempre | Muito fácil, sem cadastro em nada | Semi: 1 clique por pessoa | Nenhum | ✅ **Fase 1** |
| **B. API não oficial (Baileys / WAHA / Evolution API)** | Grátis (precisa de um servidor ligado) | Média: lê um QR Code com o seu WhatsApp | Sim | Baixo para ~30 mensagens, mas existe risco de bloqueio do número | ✅ **Fase 3, opcional** |
| **C. WhatsApp Cloud API oficial (Meta)** | Cobra por mensagem de template iniciada pela empresa | Difícil: conta Business, aprovação de template, número dedicado | Sim | Nenhum | ❌ Não é grátis |
| **D. Serviços como CallMeBot / Twilio** | CallMeBot só envia para você mesmo; Twilio é pago | — | — | — | ❌ |

### Como fica o fluxo da opção A (recomendada)

1. O sistema gera, para cada participante, um link secreto: `https://roleta.pages.dev/r/abc123`
2. Para cada pessoa aparece um botão **"Enviar para Maria 📲"**, que abre:
   ```
   https://wa.me/5511999999999?text=Oi%20Maria!%20Seu%20amigo%20oculto%20saiu%20🎁%20Abra%20aqui:%20https://roleta.pages.dev/r/abc123
   ```
3. O WhatsApp abre com a mensagem pronta e o organizador só aperta **Enviar**.
4. A Maria abre o link, vê a roleta girar e descobre quem tirou.

**Por que mandar um link e não o nome direto na mensagem?** Porque assim o organizador envia sem ver o resultado, e ele também pode participar do sorteio.

---

## 4. Arquitetura

### Fase 1: sem servidor nenhum (100% estático)

O resultado de cada pessoa vai **criptografado dentro do próprio link**. Não precisa de banco de dados.

```
┌──────────────────────────── Navegador do organizador ───────────────────────────┐
│  1. Cadastra participantes + restrições                                         │
│  2. Algoritmo de sorteio roda no próprio navegador                              │
│  3. Para cada pessoa: cifra o nome sorteado (AES-GCM) → gera link               │
│        https://site/r#<dados cifrados>.<chave>                                  │
│  4. Botões "Enviar via WhatsApp" (wa.me)                                        │
└─────────────────────────────────────────────────────────────────────────────────┘
                     │ link enviado pelo WhatsApp
                     ▼
┌──────────────────────────── Celular do participante ────────────────────────────┐
│  Página /r lê o "#" da URL, decifra no navegador e mostra a roleta + o nome     │
└─────────────────────────────────────────────────────────────────────────────────┘
```

- Tudo depois do `#` **nunca é enviado ao servidor**, então nem a hospedagem vê os dados.
- Hospedagem: **Cloudflare Pages** ou **GitHub Pages** (grátis, HTTPS, sem dormir).
- Ponto fraco: se o organizador fechar a aba antes de enviar, perde os links. Mitigação: salvar o grupo no `localStorage` do navegador e oferecer "Exportar backup".

### Fase 2: backend gratuito (painel, lista de desejos, status)

```
Frontend (Cloudflare Pages)
   │  fetch /api/*
   ▼
Cloudflare Workers (API)  ──►  Cloudflare D1 (SQLite) 
```

Alternativa equivalente: **Supabase** (Postgres + API grátis), mas o projeto pausa após 7 dias sem uso, o que é ruim para um evento anual. Por isso a Cloudflare é a recomendação: o plano grátis tem 100 mil requisições por dia e 5 GB no D1, muito acima do necessário.

### Fase 3 (opcional): envio automático

Um pequeno serviço Node.js com a biblioteca **Baileys** (ou o container pronto **WAHA**), conectado ao WhatsApp do organizador por QR Code.

- Onde rodar de graça: **Oracle Cloud Always Free** (VM ARM que fica ligada sempre), ou simplesmente **no PC do organizador** só no dia do sorteio (`npx roleta-bot`).
- Render/Koyeb no plano grátis "dormem" e derrubam a sessão do WhatsApp, por isso **não** servem para isso.
- Boas práticas anti-bloqueio: usar um número que já conversa com os participantes, intervalo aleatório de 5 a 15 s entre mensagens, mensagens com texto um pouco diferente.

---

## 5. Stack recomendada

| Camada | Tecnologia | Motivo |
|--------|-----------|--------|
| Frontend | **Vite + React + TypeScript** (ou HTML/JS puro se quiser o mínimo) | Rápido, gera site estático |
| Estilo | Tailwind CSS | Mobile-first rápido |
| Criptografia | Web Crypto API (AES-GCM, nativa do navegador) | Sem dependências |
| Hospedagem | Cloudflare Pages | Grátis, CDN, deploy automático pelo GitHub |
| API (Fase 2) | Cloudflare Workers + Hono | Grátis, não dorme |
| Banco (Fase 2) | Cloudflare D1 | SQLite grátis |
| Bot (Fase 3) | Node.js + Baileys | Grátis, sem Chrome (leve) |
| Testes | Vitest | Testar o algoritmo de sorteio |

---

## 6. Algoritmo de sorteio

Precisa garantir: ninguém tira a si mesmo, as restrições são respeitadas e todos dão e recebem exatamente um presente.

**Abordagem: ciclo único com embaralhamento + nova tentativa**

```ts
function sortear(pessoas: string[], proibidos: Set<string>): Map<string, string> {
  for (let tentativa = 0; tentativa < 10_000; tentativa++) {
    const ordem = embaralhar(pessoas);            // Fisher-Yates com crypto.getRandomValues
    const pares = new Map<string, string>();
    let ok = true;
    for (let i = 0; i < ordem.length; i++) {
      const de = ordem[i], para = ordem[(i + 1) % ordem.length];
      if (proibidos.has(`${de}->${para}`)) { ok = false; break; }
      pares.set(de, para);
    }
    if (ok) return pares;
  }
  throw new Error("Restrições impossíveis de satisfazer");
}
```

- O ciclo único (A→B→C→…→A) evita "panelinhas" de 2 pessoas que se tiram mutuamente.
- Usa `crypto.getRandomValues` em vez de `Math.random`.
- Mínimo de 3 participantes. Se as restrições forem impossíveis, avisa o usuário.

---

## 7. Modelo de dados (Fase 2)

```sql
CREATE TABLE grupos (
  id            TEXT PRIMARY KEY,     -- nanoid
  nome          TEXT NOT NULL,
  data_evento   TEXT,
  valor_sugerido TEXT,
  admin_token   TEXT NOT NULL,        -- link secreto do organizador
  sorteado_em   TEXT,
  criado_em     TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE participantes (
  id          TEXT PRIMARY KEY,
  grupo_id    TEXT NOT NULL REFERENCES grupos(id) ON DELETE CASCADE,
  nome        TEXT NOT NULL,
  telefone    TEXT NOT NULL,          -- formato E.164: 5511999999999
  token       TEXT UNIQUE,            -- link secreto de revelação
  sorteado_id TEXT REFERENCES participantes(id),
  desejos     TEXT,
  visto_em    TEXT                    -- quando abriu o link
);

CREATE TABLE restricoes (
  grupo_id  TEXT NOT NULL REFERENCES grupos(id) ON DELETE CASCADE,
  de_id     TEXT NOT NULL REFERENCES participantes(id),
  para_id   TEXT NOT NULL REFERENCES participantes(id),
  PRIMARY KEY (grupo_id, de_id, para_id)
);
```

Endpoints:
| Método | Rota | Quem usa |
|--------|------|----------|
| POST | `/api/grupos` | Organizador cria o grupo |
| PUT | `/api/grupos/:id` (com `admin_token`) | Edita participantes/restrições |
| POST | `/api/grupos/:id/sortear` | Faz o sorteio no servidor |
| GET | `/api/grupos/:id/status` | Painel: quem já viu (sem mostrar pares) |
| GET | `/api/revelar/:token` | Participante vê quem tirou + desejos |
| PUT | `/api/revelar/:token/desejos` | Participante escreve a lista de desejos |

---

## 8. Telas

1. **Início**: "Criar amigo oculto".
2. **Configurar grupo**: nome, data, valor; lista de participantes (nome + WhatsApp com máscara `(11) 99999-9999`); botão "Adicionar restrição".
3. **Sorteio**: botão grande "🎲 Sortear" com animação.
4. **Envio**: lista com um botão verde "Enviar para Fulano" por pessoa e marcação ✅ de enviado. Botão "Copiar link" como alternativa.
5. **Revelação (participante)**: roleta girando, depois "🎁 Você tirou: **João**", com data, valor sugerido e lista de desejos dele.
6. **Painel (Fase 2)**: quem já abriu o link.

---

## 9. Segurança e privacidade

- Links de revelação com token aleatório de 128 bits (impossível de adivinhar).
- Fase 1: os dados ficam só no `#` da URL, cifrados; o servidor nunca os vê.
- Fase 2: a API **nunca** devolve pares no endpoint do organizador.
- Telefones: validar e normalizar para E.164 (`55` + DDD + número); apagar o grupo automaticamente 60 dias após o evento (LGPD: guardar só o necessário).
- Rate limit nos endpoints públicos (Cloudflare tem isso no plano grátis).

---

## 10. Roadmap

| Fase | Entrega | Esforço estimado |
|------|---------|------------------|
| **1: MVP** | Site estático: cadastro, restrições, sorteio, links cifrados, envio por `wa.me`, página de revelação com roleta, deploy na Cloudflare Pages | 1 a 2 dias |
| **2** | Workers + D1: salvar grupo, lista de desejos, painel de quem já viu, reenviar link | 2 a 3 dias |
| **3** | Bot Baileys para envio automático (opcional) | 1 a 2 dias |

### Estrutura de pastas proposta
```
roleta-wpp/
├── web/                 # Frontend Vite + React (Fase 1)
│   ├── src/
│   │   ├── lib/sorteio.ts      # algoritmo + testes
│   │   ├── lib/cripto.ts       # AES-GCM para os links
│   │   ├── lib/whatsapp.ts     # monta links wa.me
│   │   └── pages/              # Configurar, Envio, Revelar
├── api/                 # Cloudflare Worker (Fase 2)
├── bot/                 # Baileys (Fase 3)
└── PLANEJAMENTO.md
```

---

## 11. Decisões em aberto

1. **Envio semiautomático (1 clique por pessoa, risco zero) é suficiente?** Ou o envio automático (Fase 3) é obrigatório desde o início?
2. Quantos participantes, em média? (Para grupos com mais de 50 pessoas, a Fase 3 passa a valer a pena.)
3. O organizador também participa do sorteio? (O desenho atual já suporta isso.)
4. Precisa de lista de desejos já na primeira versão?
