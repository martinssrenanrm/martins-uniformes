# Mudança para o Supabase: endereço próprio da Martins

**Situação (14/10/2026): feita.**
- **Endereço:** https://martinssrenanrm.github.io/martins-uniformes/
- **Projeto Supabase:** `cmerriurbtrkxiemjeto` ("martinsuniformes Project", organização Roger Martins, plano grátis). Desde 01/11/2026; o antigo `fmiyrnkzsurjlunfgwjq` foi pausado por cota e os dados foram copiados para este.
- **Dados levados:** 135 documentos, conferidos por coleção.
- **Para publicar uma mudança:** rode `tools/build.js` com a URL e a chave pública do projeto, faça o commit de `site/` e o push. A automação publica em cerca de 1 minuto.
- **Pendência:** apagar as funções desligadas `public.importar_docs` e `public.exportar_docs`, usadas só na migração. Ninguém tem permissão de usá-las. O conector do Claude não roda `drop` sem confirmação; apague pelo SQL Editor do Supabase.
- **Banco versionado:** tudo o que existe no banco está em `supabase/migrations/` (001 tabela e regras, 002 ficha pública do QR, 003 permissões, 004 anexos no QR, 005 sincronização leve, 006 arquivos no Storage, 007 eventos e métricas, 008 QR sem preço). Mudança nova no banco = arquivo novo numerado.

**Objetivo:** abrir o app em qualquer navegador, só com o e-mail e a senha do app, sem conta Claude.

## Como fica
- **Banco:** Supabase (projeto do Renan).
  - Tabela única `docs` com `path`, `col`, `data` e `updated_at`, no mesmo formato do banco do Claude.
  - Mudanças chegam ao vivo nos outros aparelhos (Realtime).
- **Login:** Supabase Auth, com e-mail e senha.
  - **Primeiro acesso:** a pessoa toca em "É meu primeiro acesso", cria a senha e confirma pelo e-mail.
  - **Esqueci a senha:** chega um link por e-mail.
  - **Gestão:** pode mandar o link de senha nova em Ajustes › Acessos.
- **Quem entra:** só quem tem o e-mail cadastrado em **Cadastros › Ajustes › Acessos**. São os documentos `usuarios/*`, conferidos pela regra `tem_acesso()` do banco. Quem não está na lista entra, mas não vê nem grava nada.
- **Site:** `site/index.html`, gerado por `tools/build.js` a partir do `app.html`. Publicado pelo **GitHub Pages** num repositório público só com o site (`martinssrenanrm/martins-app`), ou pela Vercel a partir deste repositório (`vercel.json`).
- **Modo Claude:** o mesmo `app.html` continua funcionando no link do Claude enquanto a virada não acontece. Sem `window.MARTINS_SB`, ele usa o banco do Claude.

## O que precisa vir de fora (uma vez)
1. **Projeto Supabase**, na conta do Renan.
   - Para eu preparar tudo sozinho: um **token de acesso**, criado em supabase.com/dashboard/account/tokens.
   - Guarde o token nas configurações do ambiente como variável **`SUPABASE_ACCESS_TOKEN`**.
   - Me diga o **ref** do projeto: o código do endereço `https://<ref>.supabase.co`.
2. **Onde o site fica (escolha um):**
   - **GitHub Pages (escolhido):** este repositório publica sozinho pela automação `.github/workflows/pages.yml` sempre que `site/` muda.
     - Uma vez só, o dono faz: Settings › Pages › Source **GitHub Actions**.
     - Se o GitHub pedir upgrade: Pages em repositório privado exige GitHub Pro (cerca de US$ 4/mês). Não torne este repositório público, porque ele tem prints com dados reais de clientes.
     - Endereço: `https://martinssrenanrm.github.io/martins-uniformes/`, ou um domínio próprio.
   - **Vercel:** **Add New › Project › Import** `martinssrenanrm/martins-uniformes` › Deploy. Endereço `https://martins-uniformes.vercel.app`.

## Passo a passo da virada (quem executa: Claude)
0. **Sem token, se possível:** com o conector Supabase ligado no Claude (claude.ai/customize/connectors), rode os arquivos de `supabase/migrations/` em ordem (001, 002, …) e pegue a URL e a chave pública por ele. O passo 1 abaixo é o caminho com token.
1. **Preparar o projeto.** Isso cria a tabela, as regras de acesso, o tempo real e os e-mails em português, e mostra a URL e a chave pública.
   ```
   SUPABASE_ACCESS_TOKEN=… SUPABASE_REF=<ref> APP_URL=https://<endereço-da-vercel> node tools/supabase.js
   ```
2. **Combinar uma janela de 15 minutos sem uso** do link antigo.
3. **Exportar tudo do banco do Claude.** Use o ArtifactData com `out_dir`. Coleções:
   - tipos, pessoas, forn, produtos, pedidos, lotes, consertos, clientes, arquivos, usuarios
   - config, log, mock, mockp, mockups, backup, backupp, lixeira
4. **Importar no Supabase.** A chave `service_role` vem da API de gestão (`/v1/projects/<ref>/api-keys`). Use essa chave só aqui, nunca no app.
   ```
   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_KEY=… node tools/migrar.js <pasta-exportada>
   ```
5. **Gerar o site e publicar.**
   ```
   CLIENTE=martins SUPABASE_URL=… SUPABASE_ANON_KEY=… node tools/build.js   (cliente em clientes/<id>.json)
   ```
   - Faça o commit de `site/` neste repositório.
   - **GitHub Pages:** o push de `site/` publica sozinho em cerca de 1 minuto.
   - **Vercel:** o push deste repositório já publica.
6. **Testar com a Helena:** primeiro acesso, confirmação por e-mail, pedidos e mockups aparecendo.
7. **Avisar a equipe do endereço novo.** O link do Claude fica parado, como cópia, por 30 dias.

## Testes
```
NODE_PATH=$(npm root -g) node tests/supabase.test.js
```
O teste usa um Supabase simulado e confere:
- login;
- confirmação por e-mail;
- senha errada;
- e-mail sem acesso não lê nem grava;
- mudança ao vivo entre dois aparelhos;
- "esqueci a senha";
- sair.

## Atenção
- **Senhas:** as senhas atuais não passam para o Supabase (ficam guardadas de outro jeito). Cada pessoa faz o **primeiro acesso uma vez** no endereço novo.
- **E-mail:** o envio padrão do Supabase permite poucos e-mails por hora. Para uma equipe pequena basta. Se crescer, configure um SMTP próprio.
- **Permissões:** só a gestão cria, muda ou apaga acessos, e isso vale no banco, não só na tela (`003_permissoes.sql`). Fora isso, quem tem acesso lê e grava os dados da fábrica; o perfil Operação separa as telas.

## Tráfego (egress) — cuidado no plano grátis
Em 10/2026 o projeto foi pausado por passar da cota de tráfego (5 GB/mês no plano grátis). Causa: cada aparelho baixava todas as coleções a cada 2 minutos e a cada mudança, e o "ao vivo" mandava a linha inteira (inclusive pedaços de imagem) para todos.
Desde a migração 005:
- O ao vivo escuta só `docs_sinal` (caminho + hora, ~100 bytes). O aparelho baixa só o documento que mudou.
- Ao abrir, o app usa a cópia guardada no aparelho e baixa só o que mudou desde então (cópia completa de novo a cada 3 dias).
- Imagens e backups (`mockp`, `backupp`) não geram sinal: só são baixados quando alguém abre.
- O app se atualiza sozinho quando sai versão nova (confere o endereço do site, não o banco).
Regra para quem mexe: nunca ouvir a tabela `docs` inteira nem baixar coleções inteiras em intervalo. Conferir o uso em Supabase › Organization › Usage.

## Espaço — arquivos no Storage (migração 006)
Os arquivos (mockups, artes, programas de bordado) ficavam como texto dentro da tabela `docs` (pedaços `mockp`), gastando os 500 MB do banco.
Desde a 006 vão para o Storage (bucket `arquivos`, 1 GB no plano grátis): imagem grande vira JPEG/WebP de até 2000 px (~5 vezes menor). `mock/<id>` guarda só `{st:'b/<nome aleatório>'}`.
O bucket é público só para baixar um arquivo pelo nome (nomes aleatórios, ninguém lista). Enviar e apagar exigem login com acesso.
Os arquivos antigos são levados sozinhos por um computador da gestão (não roda no celular). O espaço aparece em Cadastros › Ajustes › Cópias de segurança; acima de 80% a gestão é avisada.

## Eventos e métricas (migração 007)
- **`eventos`**: o que aconteceu, quem fez, onde e quando. Só acrescenta (ninguém altera nem apaga); reenvio não duplica (id do aparelho). Grava quem tem acesso; **lê só a gestão**.
- **`uso`**: quantas vezes cada tela foi aberta, por dia (via `uso_conta`).
- **Views `m_*`** e **`metricas(de, ate)`**: as contas ficam no banco; o painel recebe um JSON pequeno. Dias no fuso da fábrica (`config/main.fuso`, padrão America/Sao_Paulo).
- Não entra no realtime nem no `docs_sinal`: eventos não voltam para os aparelhos.
- Banco sem a 007: o app guarda os eventos no aparelho (até 5.000) e manda quando a tabela existir.
- Testar migrações sem tocar em produção: Postgres local com a imitação do Supabase (roles `anon`/`authenticated`, `auth.jwt()`, `storage`), rodando 001 a 008 em ordem.

## Venda vira pedido (migração 013)
- `ca_vendas` ganha `vendedor`, `itens` (sem custo), `detalhe` (CNPJ, observações, valores, parcelas) e `detalhe_em`. Quem preenche é a sincronização noturna do Conta Azul (`martins-uniformes-copias`), só para as aprovadas/faturadas dos últimos 90 dias.
- `vendas_para_pedido(desde)`: gestão e escritório leem as aprovadas/faturadas desde a data. O chão de fábrica não vê; `ca_vendas` continua só da gestão.
- O app chama ao abrir o Escritório (no máximo a cada 10 minutos); sem a função no banco, a lista não aparece.

## Venda nova na hora (função conta-azul, migrações 014 e 015)
- **Onde mora:** a busca no Conta Azul é a função `conta-azul` do Supabase (`supabase/functions/conta-azul`). O agendador do banco (pg_cron) chama a cada 3 min, seg–sáb, 7h–19h, e às 02:30. O botão "Buscar vendas agora" (gestão e escritório) chama a mesma função.
- **Token:** só a função usa o token do Conta Azul (`integracoes`, só o servidor lê). Trava `ca_trava` = uma busca por vez; o acesso de 1 hora é reaproveitado.
- **Segredos:** `CA_CLIENT_ID` e `CA_CLIENT_SECRET` só nos segredos da função (painel). Os códigos também podem vir de `integracoes` › `conta-azul-app` (gravados pela rotina "Vendas do Conta Azul" do repositório privado a partir dos segredos de lá). O segredo do agendador fica no Vault; o endereço da função, em `ca_config`. Nada disso vai para o navegador nem para repositório.
- **Aviso ao app:** a função grava `docs_sinal` `cavsinal/vendas`; o app recarrega só a lista de vendas.
- **014** prepara (trava, `ca_estado`, `ca_pode_buscar`, `ca_cron_confere`), **015** liga o agendador. Desligar: `select cron.unschedule('conta-azul-rapida'); select cron.unschedule('conta-azul-noite');`.
- **Troca (uma vez):** segredos colados → publicar a função (verify_jwt desligado) → tirar o horário de `conta-azul-vendas.yml` em martins-uniformes-copias → endereço em `ca_config` → 015 → tocar em "Buscar vendas agora" e conferir.

## Cópia do Conta Azul (função conta-azul-cofre, migração 020)
- **Para quê:** o contrato do Conta Azul acaba; tudo o que está lá fica guardado em `ca_registros` (tipo + id + resposta inteira), para o financeiro, orçamentos e relatórios do app.
- **Função `conta-azul-cofre`** (verify_jwt desligado; mesmos segredos, mesmo token e mesma trava da `conta-azul`): `medir` (só conta, resumo em `integracoes.info.medicao`), `carga` (importação completa em pedaços de ~45 s, guarda onde parou em `info.cofre.carga`; erro que se repete 3 vezes pula aquele pedaço e anota em `pulos`), `noite` (o que mudou nos últimos 3 dias), `conferir` (contagens do Conta Azul × banco, por tipo e ano, em `info.cofre.conferencia`). `{"modo":"carga","refazer":true}` começa outra carga do zero (não duplica).
- **A 020 só acrescenta** (tabela, funções e uma coluna vazia; não apaga nem substitui nada). **Agendador (021, à parte, depois de conferir a primeira carga):** `conta-azul-cofre-carga` a cada 2 min até a carga terminar (depois não chama mais), `conta-azul-cofre-noite` às 02:50 e `conta-azul-cofre-conferir` domingo às 03:10, com o endereço em `ca_config.cofre_url`. **022:** `conta-azul-cofre-recarga` no dia 1 de cada mês às 03:30 começa outra carga do zero (recupera o que a leitura em páginas perdeu quando um cadastro mudou no meio). **Trava de espaço:** com o banco em 400 MB a carga e a noite param sozinhas e dizem por quê (`CA_COFRE_LIMITE_MB` nos segredos da função muda o limite). Orçamentos: o total do Conta Azul conta só os em aberto; a conferência compara só esses.
- **Limites do Conta Azul (medido em 12/2026):** notas fiscais e notas de serviço só de 15 em 15 dias; contas a receber e a pagar no máximo 365 dias por busca; 600 chamadas por minuto. Serviços e notas de serviço ficam de fora (só produto).
- **Tamanho (medição de 10/12/2026):** ~6 mil pessoas, 7,4 mil contas a receber, 5,8 mil a pagar, 2,3 mil orçamentos, 1,7 mil produtos, 1 mil transferências: ~13 MB nas listas.
- **Pagamentos de cada parcela (baixas, migração 025):** o Conta Azul só dá uma parcela por vez, então o modo `parcelas` busca as contas com algo pago que ainda não têm a parcela guardada (ou que mudaram depois da última busca), em pedaços de ~40 s, e grava em `ca_registros` tipo `parcelas` (data da última baixa, valor pago com juros/multa/desconto, conta financeira, baixas sem anexos). `ca_parcelas_pendentes(n)` diz quais faltam (só o servidor); `conta-azul-cofre-parcelas` chama a cada 2 min só enquanto houver pendentes. A primeira vez são ~12 mil (cerca de 1 hora); depois, só as que a noite trouxe alteradas. Parcela que o Conta Azul não acha mais fica marcada `sem_parcela`; recusa fixa fica marcada `recusada` (volta a buscar se a conta mudar). Resumo em `info.cofre.parcelas`. A 025 só cria as duas funções e o horário. Desligar: `select cron.unschedule('conta-azul-cofre-parcelas');`.

## Financeiro do dia (migração 024)
- **O que é:** menu › Financeiro (só gestão). A receber e a pagar em aberto (vencido, vence hoje, até o fim do mês, depois) e os atrasados por cliente/fornecedor, lidos da cópia do Conta Azul (`ca_registros`, migração 020).
- **Só leitura:** a baixa continua no Conta Azul até a troca; a cópia atualiza toda madrugada (`conta-azul-cofre-noite`).
- **Funções:** `fin_resumo(hoje)` e `fin_lista(qual, faixa, hoje)`, só gestão (`eh_gestao`), calculadas no banco: o app recebe o resumo e no máximo 300 linhas por lista. Em aberto = situação diferente de recebida/paga, perdida ou cancelada e `nao_pago` > 0.
- **A 024 só cria essas duas funções** (sem tabela, sem apagar nada). Sem `ca_registros`, não faz nada.

## Entrou e saiu: caixa realizado (migração 026)
- **O que é:** menu › Financeiro › cartão "Entrou e saiu" (só gestão). O que entrou, o que saiu e o resultado de um mês, por conta (com transferências) e por dia; tocando, a lista dos pagamentos ou o extrato de uma conta.
- **De onde vem:** cada baixa das parcelas (`ca_registros` tipo `parcelas`, migração 025), na data do pagamento e pelo valor líquido (sem a tarifa do boleto); transferências (`transferencias`) saem de uma conta e entram na outra, sem mudar o total.
- **Funções:** `fin_caixa(de, ate)` e `fin_caixa_lista(de, ate, conta, sentido)`, só gestão; `fin_caixa_mov(de, ate)` (os movimentos crus) só o banco usa. No máximo 400 dias por consulta e 300 linhas por lista. `faltam` = contas pagas cujo pagamento ainda não veio (enquanto a 025 não termina).
- **A 026 só cria essas três funções** (sem tabela, sem apagar nada).

## DRE por competência e centro de custo (migrações 027 e 028)
- **O que é:** menu › Financeiro › Resultado (DRE) (só gestão). Receitas, custos e despesas de um mês ou de um ano, pela data de competência, na estrutura da DRE do Conta Azul (`categorias_dre`), com filtro por centro de custo.
- **Rateio (027):** a lista de contas do Conta Azul diz as categorias, mas não quanto vai para cada uma. O valor por categoria e por centro de custo vem da parcela (`evento.rateio`). `ca_parcelas_faltam(n)` (só o servidor) põe na fila também as contas de mais de uma categoria cuja parcela ainda não tem o rateio; o horário `conta-azul-cofre-parcelas-rateio` chama a cada 2 min (o antigo, da 025, fica sem trabalho e responde "ocupado" quando os dois coincidem). A 027 só cria duas funções e o horário. Desligar: `select cron.unschedule('conta-azul-cofre-parcelas-rateio');`.
- **Funções (028):** `fin_dre(de, ate, cc)`, só gestão. `cc` vazio = todos; `''` = sem centro de custo. Categoria → linha da DRE pela lista do Conta Azul, senão pela categoria-pai, senão pelo tipo (`entrada_dre`). Enquanto o rateio não chegou, conta de várias categorias é dividida em partes iguais (`aprox`). Perdidas e canceladas não entram (`perdidas` mostra quanto). Categoria sem linha da DRE vai para "Sem lugar na DRE" e fica fora do total.
- **A 028 só cria essa função** (sem tabela, sem apagar nada).

## Relatório de vendas e orçamentos em aberto (migração 029)
- **O que é:** menu › Financeiro › Vendas e orçamentos (só gestão): total, valor médio, por mês, por vendedor, peças mais vendidas, quem mais comprou, clientes novos e orçamentos do período. Escritório › Orçamentos em aberto (gestão e escritório): orçamentos dos últimos 90 dias, que viram pedido pela mesma conferência da venda.
- **Funções:** `vendas_relatorio(de, ate)` (gestão, no máximo 400 dias) e `orcamentos_abertos(desde)` (`ca_pode_buscar`, no máximo 300). Leem `ca_vendas`. No Conta Azul o orçamento (`SALE_PROPOSAL`) e a venda são registros separados, sem ligação; a numeração é uma só e nunca repete. "Comprou depois" = o mesmo cliente com venda aprovada/faturada em até 60 dias (aproximado).
- **Peças e vendedor:** a função `conta-azul` agora busca o detalhe também dos orçamentos em aberto dos últimos 90 dias (em cada busca rápida, no máximo 40 por vez; a rápida só roda sozinha depois da 015 ligada) e, de madrugada, das vendas de até 400 dias (`CA_RELATORIO_DIAS`), parando antes do tempo da função (40 s na rápida, 100 s à noite). Recusa fixa do Conta Azul fica marcada (`detalhe.sem_detalhe`) para não repetir.
- **A 029 só cria essas duas funções** (sem tabela, sem apagar nada).

## Menu master: produtos, estoque e frente de caixa (migração 030)
- **O que é:** no computador, quem é master (gestão marcada em Ajustes › Acessos, campo `master` no usuário) vê o menu Master. Os itens levam às telas que já existem; as novas são Início, Favoritos (`favs` no usuário, até 12), Frente de caixa e Produtos no Conta Azul.
- **Funções:** `ca_produtos(q, filtro)` (gestão): lê `ca_registros` tipo `produtos` (serviços ficam de fora), busca por nome ou começo do código, filtros `todos`, `com_saldo`, `abaixo` (abaixo do estoque mínimo), `zerado` e `nenhum` (só o resumo, usado no Início); no máximo 300. `vendas_lista(de, ate)` (gestão, até 62 dias): vendas aprovadas e faturadas de `ca_vendas`, com total e quando a cópia foi atualizada.
- **Tráfego:** o app só busca quando a tela do menu está aberta e guarda por 10 minutos.
- **O master é do app, não do banco:** quem é gestão já lê tudo isso no banco; o master só decide quem vê o menu. Só quem é master marca ou tira (se ninguém é master, a gestão marca o primeiro).
- **A 030 só cria essas duas funções** (sem tabela, sem apagar nada).

## Financeiro próprio (migração 031)
- **O que é:** menu › Financeiro ganha abas (só gestão): A pagar, A receber, Extrato, Fluxo de caixa, Competência, Inadimplentes, Contas e conciliação, Histórico e Cadastros. Resumo continua como era (lê a cópia do Conta Azul). Desenho e regras em `docs/FINANCEIRO.md`.
- **Tabelas novas (todas `fin_*`, RLS ligada sem política: só as funções leem e gravam):** `fin_config`, `fin_contas`, `fin_categorias`, `fin_centros`, `fin_lancamentos`, `fin_rateio`, `fin_parcelas`, `fin_baixas`, `fin_transferencias`, `fin_banco` (linhas do OFX), `fin_conc` (conciliação), `fin_dda`, `fin_cobranca`. Nada é apagado: excluir lançamento marca `excluido_em`; estorno marca `estornada_em` com o motivo.
- **Funções:** leituras `fin2_*` devolvem nada para quem não é gestão; gravações recusam (42501) e cada uma registra um evento `fin.*` (catálogo `EV_TIPOS`). Só `authenticated` executa; `anon` e `public` não.
- **Quem é o oficial (`fin_config.fonte`):** `app` (padrão para cliente novo) ou `conta_azul`. Com `conta_azul`, `fin2_espelho_ca()` copia contas, categorias, centros, lançamentos, parcelas, pagamentos e transferências de `ca_registros` (só grava o que mudou) e o que veio do Conta Azul fica só para ler no app. Rodar de novo não duplica.
- **Para não estourar o plano grátis:** o espelho e a importação de OFX param se o banco passar de 420 MB (`fin_cabe()`, mudar com `set fin.limite_mb`); OFX no máximo 5000 linhas por arquivo; o app só busca com a aba aberta (sem consulta em intervalo). Estimativa com os dados de hoje: 12 a 20 MB.
- **O que o app não faz (precisa de um banco ou provedor de verdade):** pagar no banco, emitir boleto ou Pix, DDA e mandar cobrança. "Informar pagamento" só registra o que já aconteceu; "agendado" não é pago.
- **A 031 só acrescenta** (tabelas, views e funções novas; nenhum `drop`, nenhuma troca de função existente).
- **032 (permissões):** o Supabase dá EXECUTE a `authenticated` em toda função nova. As auxiliares `fin_*` (sem conferência da gestão) ficam só para as `fin2_*`, que rodam como dono. Só tira permissão; a 031 atual já nasce assim.
- **Produção (10/12/2026):** 031 aplicada em 4 partes e 032 em seguida, com autorização. Conferido: as 48 funções iguais ao arquivo (md5 do corpo), tabelas vazias, banco de 241 para 242 MB, funções antigas do Resumo e horários sem mudança. Espelho: `fonte` = `conta_azul` (autorizado); rodou duas vezes em 10/12 (10.381 lançamentos, 13.136 parcelas, 12.012 pagamentos; 2ª rodada não duplicou). Banco de 242 para 257 MB; tabelas `fin_*` com 16 MB.
- **033 (correção do espelho, aplicada em 11/12/2026):** só substitui `fin2_espelho_ca`. Valor da parcela = `valor_bruto` da composição; principal da baixa = `valor_bruto` (no Conta Azul `valor_liquido = bruto + juros + multa − desconto − tarifa`); perda provisória para conta perdida sem detalhe; rateio sem refazer toda noite. Depois dela, o em aberto bate com o Conta Azul (a pagar ao centavo; a receber com R$ 112,70 de 2 registros estranhos de lá). Detalhes e números em `docs/FINANCEIRO-ENTREGA.md`.
- **035 (linha da DRE de cada categoria):** tabela `fin_dre_categoria` (sem acesso direto) e `fin2_dre_categorias()` / `fin2_dre_categoria_salvar(p)` (gestão; evento `fin.dre.categoria`). Substitui `fin_dre` da 028 com uma única mudança: a escolha do app vale antes da do Conta Azul; `fora` = fora da DRE (o app mostra à parte, fora dos totais). Desfazer: o corpo da `fin_dre` da 028 com `create or replace`. **Aplicada em 11/12/2026** com a classificação das 25 categorias aprovada pela gestão.
- **034 (espelho toda noite):** `financeiro-espelho-noite`, 06:20 UTC (03:20 Brasília), depois de `conta-azul-cofre-noite`. Desligar: `select cron.unschedule('financeiro-espelho-noite')`.

## Extrato do banco pelo Pluggy e categoria lembrada (migração 036, função pluggy)
- **O que é:** Financeiro › Contas e conciliação › **Extrato automático do banco** (só gestão; módulo `pluggy` em Partes do app). A gestão liga o banco uma vez na janela do Pluggy (Open Finance: a senha é digitada no banco), escolhe para qual conta do app vai o extrato de cada conta do banco, e as linhas chegam sozinhas toda noite e no "Buscar extrato agora". Mesma regra do OFX: `fin2_ofx_importar` grava, o mesmo FITID (`pluggy:<id da transação>`) não entra de novo e o que é exato concilia sozinho. Só conta corrente e poupança (cartão de crédito ainda não); transação pendente não entra.
- **Tabelas novas (RLS sem política):** `fin_pluggy` (cada ligação: item do Pluggy, situação, última busca), `fin_pluggy_contas` (conta do banco → conta do app, desde quando, última data trazida), `fin_cat_regras` (categoria lembrada). Coluna nova `fin_config.pluggy_url` (a própria função grava o endereço dela).
- **Categoria lembrada:** ao conciliar uma linha do banco com um pagamento (criado na hora ou que já existia), `fin_cat_aprende` guarda a categoria de maior valor e o centro de custo pela descrição da linha sem números (`fin_cat_chave`; "PIX ENVIADO" sozinho não conta). `fin2_cat_sugestoes(p)` mostra "Categoria de costume" e "Criar lançamento" já vem com ela. Receita e despesa separadas. Mudou a categoria: vale a nova (evento `fin.categoria.lembrada`).
- **Substitui duas funções:** `fin_exige()` (também aceita a chave do servidor, `service_role`, para a busca da noite gravar; logado continua precisando ser gestão) e `fin2_conciliar` (o corpo da 031 mais a linha `perform fin_cat_aprende(...)`; o teste confere que o resto é igual). Desfazer: os corpos da 031 com `create or replace`.
- **Função `pluggy` (verify_jwt desligado; a conferência é feita nela):** modos `token` (janela do Pluggy), `salvar`, `buscar` e `desligar`. Quem chama: gestão logada (`eh_gestao`) ou o agendador (`x-agendador` = segredo `pluggy_cron` do Vault, que a 036 cria sozinha; só `buscar`). Segredos: **`PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET`** (painel do Pluggy › Aplicação; no Supabase › Edge Functions › Secrets). A chave secreta nunca vai para o navegador.
- **Noite:** `financeiro-pluggy-noite` às 06:40 UTC (03:40 Brasília), depois do espelho do Conta Azul; não faz nada sem ligação com conta escolhida. Se o banco não atualizou no Pluggy há mais de 20 horas, a função pede a atualização (as linhas chegam na busca seguinte). Desligar: `select cron.unschedule('financeiro-pluggy-noite')`.
- **Para ligar em produção (com autorização):** aplicar a 036; publicar a função `pluggy` com verify_jwt desligado; pôr os dois segredos; no painel do Pluggy, se a aplicação restringir domínios do Connect, liberar o endereço do app.
- **Plano grátis:** usa a trava de 420 MB e o limite de 5000 linhas do OFX; poucas linhas por dia.

## Cópia no Google Drive (função copia-drive, migração 023)
- **O que faz:** todo dia às 23:07 (Brasília) pega a última cópia diária do app (`backup/` + `backupp/`), confere (todas as partes, tamanho, abre e tem pedidos e produtos), comprime em gzip e sobe para a pasta "Cópias de segurança do app" no Google Drive de quem ligou. Se a cópia do dia já foi, não sobe de novo (economiza tráfego). Uma vez por semana sobe também `eventos`, `ca_vendas`, `ca_registros` e as tabelas do financeiro próprio (`fin_config`, `fin_contas`, `fin_categorias`, `fin_centros`, `fin_lancamentos`, `fin_parcelas`, `fin_rateio`, `fin_baixas`, `fin_transferencias`, `fin_banco`, `fin_conc`, `fin_cobranca`, `fin_dda`, `fin_dre_categoria`) em JSON Lines comprimido, página por página. Tabela que não existe no banco é pulada.
- **Nada é apagado:** nem no banco, nem no Drive. ~1 MB por dia + ~3 MB por semana ≈ 0,5 GB por ano no Drive. Diminuir as cópias de dentro do banco (hoje 14 dias) é outra decisão, só com autorização.
- **Permissão:** escopo `drive.file` (o app só enxerga o que ele mesmo criou). A permissão duradoura fica em `integracoes` › `google-drive`; o app só vê o resumo por `copia_estado()` (gestão).
- **Ligar (gestão):** Cadastros › Ajustes › Cópias de segurança › Ligar cópia no Google Drive → tela do Google → volta para o app (`#drive=ok`). A volta é redirecionamento porque o Supabase mostra HTML como texto puro.
- **Uma vez, no Google Cloud (cada cliente o seu):** projeto → ativar Google Drive API → tela de consentimento Externa, **publicada em produção** (senão a permissão vence em 7 dias) → cliente OAuth "Aplicativo da Web" com o URI de redirecionamento `https://<ref>.supabase.co/functions/v1/copia-drive` → `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` só nos segredos da função (painel do Supabase). Nunca no chat nem no repositório.
- **Ordem:** publicar a função (verify_jwt desligado) → endereço em `copia_config` → 023 (cria o segredo do agendador no Vault e o horário `copia-drive`) → ligar no app → "Mandar para o Drive agora" e conferir o arquivo no Drive. Desligar: `select cron.unschedule('copia-drive');`.
- **Tráfego:** ler a cópia do dia ≈ 5,5 MB; dados extras ≈ 25 MB por semana. Total ≈ 0,3 GB/mês dos 5 GB.

## Página pública do QR (migração 008)
A etiqueta vai para o prestador: a ficha pública **não leva o preço unitário nem o registro das etapas** (quem fez e quando). O mockup que já está no Storage volta como `st:<nome>` e o app baixa direto.

## Migração 017: cartão do pedido no QR code (16/11/2026)
Rodar `supabase/migrations/017_qr_cartao.sql` no SQL Editor do Supabase (pode rodar de novo). Sem ela, o QR continua abrindo a ficha, mas sem o cartão do pedido.

## Correções da auditoria (16/11/2026): o que depende de aprovação
Todas foram testadas num Postgres de teste (imitação do Supabase, não o banco real) com as migrações 001–019 (sem a 015, que precisa do pg_cron), antes e depois de aplicar 017–019. Nenhuma foi aplicada na produção.

**Sem a 019 (banco de hoje):** o app lê, junta e grava só o que mudou (proteção parcial). Se duas pessoas salvarem o mesmo pedido no mesmo instante, uma lista pode ficar só com a versão de uma delas. Ajustes › Onde ficam os dados mostra qual proteção está valendo.

| Ordem | O quê | Como aplicar | Como conferir | Como voltar atrás |
|---|---|---|---|---|
| 1 | Publicar o app (enviar o ramo para a main) | push; o GitHub roda os testes e publica | Actions verde; Pedidos › Quadro abre na largura toda | reverter o commit na main |
| 2 | Migração 017 (cartão no QR, checklist sem nomes) | SQL Editor › colar `017_qr_cartao.sql` › Run | ler um QR: aparece "Cartão do pedido" com a coluna e o checklist certo | rodar de novo a `008_qr_sem_preco.sql` |
| 3 | Migração 019 (pedido sem sobrescrever: `doc_update_se` e `doc_set_se`) | colar `019_pedido_sem_sobrescrever.sql` › Run | `select public.doc_update_se('x','{}','{}'), public.doc_set_se('x','{}','{}');` devolve `false, false` sem erro; no app, Ajustes › Onde ficam os dados diz "proteção completa" depois do primeiro pedido salvo (recarregar o app depois de rodar) | `drop function public.doc_update_se(text,jsonb,jsonb); drop function public.doc_set_se(text,jsonb,jsonb);` (o app volta sozinho à proteção parcial e avisa) |
| 4 | Função `arquivo-qr` | Edge Functions › Deploy (`supabase/functions/arquivo-qr`), verify_jwt desligado | chamar com um token e chave válidos devolve `{url}` | apagar a função |
| 5 | Migração 018 (arquivos só com acesso) — **só depois de 1 e 4** | colar `018_arquivos_privados.sql` › Run | no app logado, baixar um anexo funciona; no QR, o anexo abre; o link público antigo dá erro | `update storage.buckets set public = true where id = 'arquivos';` |
