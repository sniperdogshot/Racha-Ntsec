# ⚽ Racha NTSEC FC

App web para organizar o racha: notas definidas pelo organizador, sorteio de times equilibrados, registro dos rachas (gols e assistências) e perfil dos jogadores.

## Como usar

Abra o `index.html` no navegador (ou publique no GitHub Pages: *Settings → Pages → Deploy from branch → main / root*).
Não precisa instalar nada. Sem nuvem, os dados ficam só no navegador (localStorage). Com o Supabase ligado (veja abaixo), todo mundo que abre o link vê e edita os mesmos dados.

## No celular

- As abas ficam numa barra fixa embaixo. Na aba Sorteio, um botão **Sortear** fica sempre visível enquanto você marca quem vai jogar.
- A janela de editar jogador sobe de baixo e os botões Salvar e Cancelar ficam sempre à vista.
- Para usar como app: no Android (Chrome), menu ⋮ → **Adicionar à tela inicial** (ou **Instalar app**); no iPhone (Safari), botão de compartilhar → **Adicionar à Tela de Início**. Abre em tela cheia, com o ícone ⚽.

## Vários rachas

A primeira tela é **Escolha o racha**. Cada racha (grupo) tem os próprios jogadores, notas, sorteios, jogos e rankings, e eles não se misturam. Use “Criar novo racha” para começar outro grupo do zero, e ✏️/🗑️ para renomear ou excluir. Dentro de um racha, “⇄ trocar racha” volta para essa tela. O endereço com `#g=…` abre direto num racha (ex.: `…/Racha-Ntsec/#g=ntsec`). O NTSEC FC mantém todos os dados que já existiam.

## Abas

- **Jogadores**: cadastro com nome, foto, posição principal e secundária (Goleiro, Lateral, Zagueiro, Volante, Meia, Atacante), ranking por nota e backup. No ✏️ dá para **definir a nota geral** de 1 a 10, e ela vira os pontos para distribuir entre as 8 habilidades (nota × 8; nota 7 = 56 pontos). A média das habilidades é sempre a nota. Mudar a nota escala as habilidades proporcionalmente. Para subir uma habilidade, é preciso tirar ponto de outra, e “Distribuir o que sobra” e “Igualar tudo” ajudam. Sem nota definida, a nota vem da média dos votos, e cada habilidade pode ser ajustada livremente (↺ volta aos votos).
- **Lista do WhatsApp** (no Sorteio, botão “📋 Colar lista do WhatsApp”): cole a mensagem do grupo como ela vem:
  ```
  Racha NTsec
  segunda-feira, 14 de dezembro de 2026 às 19:00
  No Alvo Society
  *Valor: 16 reais*
  *Pix Lucas:* 859...
  Lista:
  1 Lucas ✅
  2 Gustavo
  Goleiros:
  1- Pedao
  Lista de Espera:
  1 - Wil
  ```
  O app lê o título, a data, a hora, o local, o valor e o Pix. Também lê a lista na ordem de chegada (✅ = pagou), os goleiros e a lista de espera. Cada nome é ligado a um jogador cadastrado (✓ encontrado, ≈ parecido, novo). Na tela de conferência dá para trocar o jogador ligado a cada nome, e o app lembra o apelido para as próximas listas. Ao confirmar, a presença já fica marcada. Os goleiros (no máximo 2) são fixos e **não entram no sorteio**: só os jogadores de linha são divididos, e os goleiros aparecem à parte no resultado, no texto do WhatsApp e no racha. O sorteio, o texto do WhatsApp e o racha criado usam o nome, a data e o local da lista.
- **Sorteio**: marque quem vai jogar, na ordem de chegada. Escolha o **nº de times**, os **jogadores por time** ou os dois:
  - só nº de times: todos os confirmados são divididos entre os times;
  - só jogadores por time: forma times completos e, se sobrar gente, um time incompleto;
  - os dois: forma os times completos, e quem chegou por último fica de fora como próximo.

  O sorteio equilibra a nota média, as posições (a secundária conta meio jogador naquele setor, e Goleiro tem peso maior) e as habilidades. Cada time mostra quantos jogadores tem em cada setor (DEF/MEI/ATA) e a média de cada atributo. “Outra opção” gera uma divisão diferente que continua equilibrada. Os times podem ser copiados para o WhatsApp.
- **Rachas**: cada racha fica salvo com nome, data, times, gols e assistências, e dá para ter quantos quiser (até vários no mesmo dia). Crie com “+ Novo racha” ou direto do Sorteio com “Criar racha com esses times”. Dentro do racha, lance gols e assistências com + e −. O placar de gols de cada time é somado sozinho. Rachas antigos podem ser abertos, editados ou excluídos.
- **Destaques**: rankings de ⭐ melhores notas, 🛡️ melhores defensores (laterais, zagueiros e volantes, pela Defesa), 🎯 melhores meias (volantes e meias, por Passe e Habilidade), ⚡ melhores atacantes (por Finalização e Velocidade), ⚽ artilheiros e 🅰️ garçons. Nos rankings por setor conta a posição principal e a secundária, e quem não tem esses atributos entra com a nota geral. Artilheiros e garçons podem ser filtrados no geral, por ano, por mês ou por racha.
- **Perfil**: card do jogador com overall (nota × 10, de 0 a 99), posição, bandeira, foto e as 8 habilidades (FOR, VEL, HAB, DEF, PAS, FIN, RES, GAR, de 0 a 99; sem valor, usa o overall). O card fica dourado a partir de 80, prata de 65 a 79 e bronze abaixo de 65. “Compartilhar card” gera uma imagem PNG para mandar no WhatsApp. Abaixo do card ficam as estatísticas (geral ou por ano), os atributos e os últimos rachas. A foto só sai na imagem compartilhada quando o app está publicado, por exemplo no GitHub Pages; aberto direto do arquivo, o navegador bloqueia a foto.

## Dados

- A primeira carga do NTSEC FC traz os jogadores e as fotos, **sem notas**. As notas são definidas no ✏️ de cada jogador.
- *Zerar notas* (em Jogadores → Dados) apaga as notas e as habilidades de todos os jogadores do racha aberto. Jogadores, rachas, gols e assistências continuam.
- *Exportar / compartilhar* (em Jogadores) tira a lista em **PDF** (nota, posição e as 8 habilidades), **planilha** (abre no Excel ou Google Planilhas, com jogos, gols e assistências), **texto para o WhatsApp** (ranking das notas) ou **cópia de segurança** (arquivo com tudo, para restaurar depois em *Restaurar cópia de segurança*).

## Nuvem (Supabase): todo mundo vê as mesmas notas

1. Crie um projeto grátis em [supabase.com](https://supabase.com) (deixe *Enable Data API* marcado).
2. No projeto, abra **SQL Editor → New query**, cole o conteúdo de [`supabase.sql`](supabase.sql) e clique em **Run**.
3. Em **Project Settings → API**, copie a *Project URL* e a chave *anon public* (ou *publishable*) para [`js/config.js`](js/config.js).
4. Publique (commit + push). O ícone ☁️ no topo indica que está sincronizado; ⚠️ indica sem conexão (o que você mudar fica no aparelho e é enviado quando a conexão voltar).

Como funciona:
- Cada jogador, racha salvo, presença, sorteio e lista do jogo é uma linha da tabela `racha_items`. O app manda só o que mudou, e as mudanças chegam na hora para quem está com o site aberto.
- Quem tem o link pode ver e editar. A chave do `config.js` é pública por natureza; não coloque ali a chave *service_role*.
- A primeira pessoa a abrir um racha com a nuvem vazia envia os dados que tem no aparelho. Se um aparelho que já tinha notas abrir depois e encontrar dados diferentes na nuvem, ele guarda os dele e mostra em Jogadores → Dados a opção **Recuperar dados deste aparelho**.
- A aba aberta, o filtro e o jogador do perfil continuam sendo de cada aparelho.
