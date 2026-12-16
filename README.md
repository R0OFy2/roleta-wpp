# 🎁 Roleta do Amigo Oculto (com WhatsApp)

Sorteador de amigo oculto que **envia automaticamente** no WhatsApp de cada pessoa quem ela tirou.
O resultado fica escondido do organizador, que pode participar do sorteio, até ele clicar em "Mostrar a lista".

- Conecta no seu WhatsApp por **QR Code**, igual ao WhatsApp Web (biblioteca open source [Baileys](https://github.com/WhiskeySockets/Baileys), não é a API oficial).
- **Nomes não podem repetir. Telefones podem**: crianças podem usar o celular dos pais e cada uma recebe a própria mensagem, com o nome dela.
- Opção "quem divide o mesmo número não se tira" (vem ligada), para a mãe não descobrir quem o filho tirou e vice-versa.
- Restrições opcionais (ex.: casais não se tiram).
- **Escolher quem tira quem** (opcional): os pares definidos saem com certeza, o resto é sorteado. A mensagem é igual à das outras pessoas.
- **Ver quem tirou quem** depois do sorteio, no botão "👀 Quem tirou quem" (fica escondido até você pedir), com opção de copiar a lista.
- Acompanha o status de cada mensagem: enviada ✓, entregue ✓✓, lida ou falhou. Dá para corrigir o número e reenviar.
- Custo: **R$ 0**.

---

## ⚡ Jeito rápido (Windows)

Precisa ter instalado o [Node.js LTS](https://nodejs.org) e o [Git](https://git-scm.com/download/win). Depois, abra o **Prompt de Comando** e cole:

```bash
git clone -b claude/jolly-allen-0a63jh https://github.com/R0OFy2/roleta-wpp.git && cd roleta-wpp && iniciar.bat
```

Ele instala tudo, pede para você criar uma senha e abre o painel no navegador.
Nas próximas vezes, basta dar **dois cliques no `iniciar.bat`** dentro da pasta `roleta-wpp`.

No Mac/Linux, use `./iniciar.sh` no lugar de `iniciar.bat`.

## Rodar no seu computador (recomendado)

**1. Instale o Node.js:** baixe a versão **LTS** em <https://nodejs.org> (avançar, avançar, concluir).

**2. Baixe o projeto:** no GitHub, clique em **Code → Download ZIP** e extraia a pasta. Se tiver git:

```bash
git clone -b claude/jolly-allen-0a63jh https://github.com/R0OFy2/roleta-wpp.git
```

**3. Abra o terminal na pasta do projeto.** No Windows, abra a pasta, clique na barra de endereço, digite `cmd` e aperte Enter. Depois instale as dependências:

```bash
npm install
```

**4. Teste sem WhatsApp (opcional).** As mensagens aparecem no terminal e a senha é `teste`:

```bash
npm run dev
```

**5. Configure a senha.** Copie o arquivo `.env.example` com o nome `.env` (no Windows: `copy .env.example .env`). Abra o `.env` no Bloco de Notas e troque `troque-esta-senha` pela sua senha.

**6. Rode de verdade:**

```bash
npm start
```

O terminal mostra os endereços:

```
🎄 Roleta do Amigo Oculto rodando!

   Neste computador:  http://localhost:3000
   No celular (mesmo Wi-Fi):  http://192.168.0.15:3000
```

### Usar pelo celular 📱
- Conecte o celular no **mesmo Wi-Fi** do computador e abra o endereço "No celular" no navegador.
- Na primeira vez, o Windows pergunta se libera o Node.js na rede: marque **Redes privadas** e clique em **Permitir**.
- O **QR Code** precisa ser lido com o celular, então abra o painel no **computador** só para conectar o WhatsApp. Depois disso, dá para fazer tudo pelo celular.
- **Deixe o computador ligado e a janela do terminal aberta** até aparecer "Todas as mensagens foram enviadas". Ajuste o Windows para não suspender nesse tempo.

---

## Hospedar de graça na internet (Oracle Cloud Always Free)

O envio pelo WhatsApp precisa de um servidor **sempre ligado** (a conexão fica aberta). Serviços grátis que "dormem", como Render, Koyeb e Vercel, derrubam a conexão. A **Oracle Cloud** dá uma máquina virtual grátis para sempre.

1. Crie a conta em <https://www.oracle.com/br/cloud/free/>. Ela pede cartão só para verificação; o plano Always Free não cobra.
2. **Compute → Instances → Create instance**
   - Image: **Ubuntu 22.04 ou 24.04**
   - Shape: **VM.Standard.A1.Flex** (ARM, 1 OCPU e 6 GB já sobram) ou **VM.Standard.E2.1.Micro**. Os dois aparecem com o selo *Always Free*.
   - Baixe a chave SSH que ela gera.
3. Libere as portas 80 e 443: na página da instância, clique na **Subnet → Security List → Add Ingress Rules** e crie uma regra com Source `0.0.0.0/0` e Destination port `80,443`.
4. Conecte na VM (o IP aparece na página da instância):
   ```bash
   ssh -i sua-chave.key ubuntu@IP_DA_VM
   ```
5. Na VM, rode:
   ```bash
   git clone https://github.com/R0OFy2/roleta-wpp.git && cd roleta-wpp && bash deploy/instalar.sh
   ```
   O script instala tudo, pede a senha do painel, configura o **HTTPS automático** (endereço grátis `roleta.SEU-IP.sslip.io`, sem precisar comprar domínio) e deixa o sistema iniciando sozinho.
6. Abra o endereço que aparecer no final, faça login e leia o QR Code.

Comandos úteis na VM:

```bash
journalctl -u roleta -f
```

```bash
sudo systemctl restart roleta
```

Para atualizar o sistema depois de mudanças no código:

```bash
cd ~/roleta-wpp && git pull && npm ci --omit=dev && sudo systemctl restart roleta
```

---

## Link de inscrição e sorteio agendado

1. No grupo, clique em **Criar link de inscrição** e depois em **Mandar no WhatsApp** para enviar no grupo da família.
2. Cada pessoa abre o link, coloca **nome + WhatsApp** e já aparece na sua lista. Nome repetido é recusado; número sem WhatsApp também.
3. Em **⏰ Agendar o sorteio**, escolha dia e hora. Na hora marcada, as inscrições fecham e o sistema sorteia e envia sozinho.
4. **Deixe o computador ligado e o WhatsApp conectado até a hora do sorteio.** Se o WhatsApp estiver desconectado na hora, o painel mostra o aviso e o sistema tenta de novo a cada 30 segundos.

Para o link sair com o endereço público, coloque no `.env`, por exemplo:

```
URL_PUBLICA=https://nex7.tail22f018.ts.net:8443
```

## Como usar

1. **Conecte o WhatsApp**: WhatsApp no celular → ⋮ → *Dispositivos conectados* → *Conectar um dispositivo* → leia o QR Code da tela.
2. **Crie o amigo oculto** e adicione os participantes (nome + WhatsApp).
3. (Opcional) Adicione **restrições** e ajuste a **mensagem**, a data e o valor sugerido em ⚙️ Configurações.
4. Clique em **🎲 Sortear e enviar no WhatsApp**. As mensagens saem uma por uma, com alguns segundos entre elas.
5. Acompanhe o status. Se alguma falhar, clique em **Corrigir nº** ou **Reenviar**.
6. Depois do evento, **exclua o grupo** e clique em **Desconectar** no WhatsApp. Isso apaga os nomes, os telefones e a sessão.

Exemplo da mensagem que cada pessoa recebe:

```
🎁 *Amigo Oculto Natal da Família 2026*

Olá, *Joãozinho*! O sorteio foi feito.

Você tirou: *Vó Lúcia* 🤫

📅 Data: 24/12/2026
💰 Valor sugerido: R$ 50

Não conte pra ninguém!
```

---

## Desenvolvimento

```bash
npm test
```

| Pasta/arquivo | O que faz |
|---|---|
| `src/sorteio.js` | Algoritmo de sorteio (ciclo único, restrições, mesmo número) |
| `src/whatsapp.js` | Conexão Baileys (QR Code, envio, recibos de entrega) e versão fake |
| `src/servico.js` | Regras: grupos, participantes, fila de envio |
| `src/app.js` | API HTTP (Hono) com login por senha |
| `src/db.js` | Banco SQLite (nativo do Node, sem instalar nada) |
| `public/` | Painel do organizador com tema de Natal, feito para celular (HTML/CSS/JS puro) |
| `deploy/` | Script de instalação, serviço systemd e Caddy (HTTPS) |

Veja o [PLANEJAMENTO.md](PLANEJAMENTO.md) para as decisões de arquitetura.
