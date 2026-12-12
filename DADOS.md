# Onde ficam os dados do Sistema Martins (e regras para não perder nada)

**Casa dos dados:** banco da nuvem do artifact (capability `db`).
- Cada cadastro é um documento: `notas/` (Caixa de entrada do Quadro; anotação tirada ou que virou pedido fica marcada com `feito`, nunca é apagada), `pedidos/`, `lotes/`, `pessoas/`, `produtos/`, `clientes/`, `arquivos/`, `usuarios/`, `catcli/` (tipo de cada cliente do Conta Azul), `cavenda/` (venda do Conta Azul que não vai para a produção), `cavauto/` (trava de "venda faturada vira pedido sozinha": um documento por venda, para dois aparelhos não criarem o mesmo pedido; não entra na sincronização), `custos/` (custo por peça de cada produto: só a gestão lê e grava, migração 016; não entra nas cópias de segurança nem na lixeira, e a história fica nos eventos `custo.informado`), etc.
- As configurações ficam em `config/main`.
- O **Quadro de pedidos** guarda dentro de cada pedido as etiquetas (`etq`), os responsáveis (`resp`), a capa e o checklist (`ck`, com quem marcou e quando). A coluna não é guardada: é calculada pela produção. Colunas, etiquetas e checklist padrão ficam em `config/main › quadro`.
- **Duas pessoas no mesmo pedido:** antes de gravar um pedido, o app lê o que está no banco e junta as duas versões (checklist, comentários, anexos, etiquetas, responsáveis). Com a migração 019, a gravação só acontece se o banco não mudou nesse meio-tempo; se mudou, o app junta de novo e tenta outra vez.
- **Arquivos do pedido:** trocar por versão nova guarda a anterior dentro do próprio arquivo (`ver`), sem apagar o binário. Tirar do pedido não apaga: fica em `ped.arqRm` com quem tirou e quando. Comentários ficam no pedido (`coment`), com o texto anterior quando alguém muda.
- O histórico fica em `log/` (um documento por semana e por aparelho).
- Imagens e arquivos grandes (mockups, artes, bordados) ficam em partes: `mock/<id>` (resumo) + `mockp/<id>~N` (conteúdo).
- O aparelho guarda uma cópia local para funcionar sem internet.
- **Cópia do Conta Azul (tabela `ca_registros`, migração 020):** clientes e fornecedores, produtos, orçamentos, contas a receber e a pagar, transferências, contratos, notas fiscais, categorias, centros de custo e contas, um registro por linha com a resposta inteira do Conta Azul. Fica no banco do Supabase (não nos documentos do app, não sincroniza com os aparelhos). Lê só a gestão e o escritório; quem grava é a função `conta-azul-cofre`. Registro apagado no Conta Azul continua aqui (a conferência semanal mostra a diferença). As vendas continuam em `ca_vendas`.

## Proteções
1. **Lixeira:** nada é apagado de vez. Antes de apagar um documento, o app grava uma cópia em `lixeira/` (60 dias). Dá para restaurar em Cadastros › Ajustes › Cópias de segurança.
2. **Cópia diária:** `backup/<AAAA-MM-DD>` + `backupp/` com o estado completo. Ficam 14 dias. Também há cópia antes de apagar exemplos e antes de restaurar.
3. **Cópia em arquivo:** botão "Baixar cópia em arquivo" (JSON) e "Restaurar de um arquivo" (aceita também o `.json.gz` do Google Drive).
3b. **Cópia no Google Drive (Supabase, função `copia-drive`, migração 023):** quando a gestão liga, toda noite a última cópia diária vai comprimida para uma pasta no Drive dela (`copia-app-<AAAA-MM-DD>.json.gz`); uma vez por semana vão também os eventos, os dados do Conta Azul e as tabelas do financeiro próprio (`fin_*`, desde 11/12/2026) (`dados-extras-<dia>.jsonl.gz`). Nada é apagado, nem no banco nem no Drive. A permissão do Google fica em `integracoes` › `google-drive` (só o servidor lê).
3c. **Pagamentos das parcelas (migração 025):** a função `conta-azul-cofre` traz do Conta Azul a data e a conta de cada pagamento para `ca_registros` (tipo `parcelas`), só acrescentando; nada é apagado.
3e. **Entrou e saiu (migração 026):** só lê os pagamentos das parcelas e as transferências (`ca_registros`); não grava nada.
3f. **DRE (migrações 027 e 028):** a 027 traz o rateio por categoria e centro de custo junto com a parcela (`ca_registros`, só acrescentando); a 028 só lê. Nada é apagado.
3g. **Relatório de vendas e orçamentos (migração 029):** só lê `ca_vendas`. O pedido feito de um orçamento guarda o número dele em "Nº do pedido no Conta Azul" e `deOrc`; ligar a um pedido que já existe só acrescenta o número (evento `venda.ligada`).
3h. **Menu master (migração 030):** `master: true` e `favs` (atalhos) ficam no próprio usuário (`usuarios/<id>`). Marcar ou tirar o master registra o evento `acesso.alterado` (de `gestao` para `master` e volta). As funções `ca_produtos` e `vendas_lista` só leem a cópia do Conta Azul.
3i. **Financeiro próprio (migração 031):** contas, categorias, centros de custo, lançamentos, parcelas, pagamentos, transferências, linhas do extrato do banco (OFX) e conciliações ficam nas tabelas `fin_*` do Supabase (não em `docs`, não sincronizam). Nada é apagado: excluir e estornar só marcam data, quem e motivo, e cada operação vira evento `fin.*`. O que veio do Conta Azul (espelho) só se lê no app enquanto o Conta Azul for o oficial.
3k. **Extrato pelo Pluggy e categoria lembrada (migração 036):** a ligação com o banco fica em `fin_pluggy` e `fin_pluggy_contas` (qual conta do banco vai para qual conta do app); as linhas do extrato entram em `fin_banco` como as do OFX. A senha do banco nunca passa pelo app (fica no banco e no Pluggy); a chave do Pluggy fica só nos segredos da função. Desligar marca a data e quem: o que já veio fica. A categoria lembrada de cada descrição fica em `fin_cat_regras` (vale a última usada; cada mudança vira evento `fin.categoria.lembrada`).
3j. **Linha da DRE de cada categoria (migração 035):** a escolha feita no app (DRE › Onde cada categoria entra) fica em `fin_dre_categoria` (id da categoria → código da linha ou `fora`) e vale antes da do Conta Azul. Cada mudança vira evento `fin.dre.categoria` com o antes e o depois; voltar para a do Conta Azul apaga só essa escolha.
3d. **Financeiro do dia (migração 024):** só lê a cópia do Conta Azul (`ca_registros`); não grava nada. A baixa continua no Conta Azul até a troca.
4. **Trava de reinicialização:** a tela "Vamos começar" nunca aparece se já existir qualquer pedido, lote, pessoa, produto ou empresa na nuvem.
5. **Mockups e arquivos:** o envio é conferido. Se falhar, o app tenta de novo e conserta sozinho.

## Regras para qualquer atualização futura do código
- **Nunca** tirar um nome da lista `COLS`, nem renomear uma coleção. Só acrescentar.
- Migração de formato: **copiar primeiro, conferir, só depois deixar de usar o antigo**. Nunca apagar dado antigo na mesma versão.
- Novos campos entram com valor padrão em `normalizar()` e `cfgDefaults()`, sem remover campos existentes.
- Antes de publicar, rodar:
  - `NODE_PATH=$(npm root -g) node tests/dados-persistem.test.js`
  - `NODE_PATH=$(npm root -g) node tests/mockup-original.test.js`
- Para mudanças grandes, fazer um ensaio com uma cópia dos dados reais: baixar as coleções com o ArtifactData, carregar num banco falso e conferir que nada sumiu.

## Quem consegue salvar (regra da plataforma Claude)
- O banco do app só aceita gravação de quem é **da organização dona do app** (Leaderei) ou foi **convidado por e-mail como Editor** — e o convite de Editor para gente de fora só vale **enquanto o app não está compartilhado por link público**.
- Quem entra pelo link público com uma conta de fora (ex.: Gmail da Helena) **só consegue ver**. Sem estar logado no Claude, não vê nada.
- O app nunca trabalha "só no aparelho": sem nuvem mostra a tela "Este aparelho não está ligado à nuvem"; com acesso só de leitura mostra a faixa vermelha "Só leitura" e desfaz a mudança na hora (nada finge que salvou).
- Pedidos que um aparelho antigo tinha só na memória dele aparecem na Fábrica com o botão **Enviar** para a nuvem.
- Teste: `tests/sincronia.test.js`.
