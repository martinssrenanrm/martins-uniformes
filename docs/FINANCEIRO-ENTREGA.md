# Financeiro próprio: relatório de entrega

Situação em 11/12/2026. Publicado na main em 11/12/2026 (commit a1e7f5b). A correção 033 e o espelho da noite (034) foram aplicados em produção em 11/12/2026, com autorização. Desenho e as 14 regras: `docs/FINANCEIRO.md`.

**Resumo honesto:**
- **No banco de produção:** 031 e 032 aplicadas. O Conta Azul é o oficial e o espelho já rodou duas vezes (banco de 242 para 257 MB; tabelas do financeiro com 16 MB).
- **No app:** telas prontas, testadas e publicadas na main (só a gestão vê).
- **Conferência com o Conta Azul (depois da 033):** a pagar igual ao centavo; a receber com R$ 112,70 de diferença, que são 2 registros estranhos no próprio Conta Azul; perdas iguais (R$ 201.041,23).
- **Atualização:** o espelho roda sozinho toda noite às 03:20 (Brasília), depois da cópia do Conta Azul das 02:50.
- **Não feito, porque depende de contrato com banco ou provedor:** pagar no banco, boleto, Pix, DDA e envio de cobrança.

## 1. O que foi implementado e onde

### Banco: `supabase/migrations/031_financeiro_proprio.sql` e `032_financeiro_permissoes.sql`

**13 tabelas `fin_*`:**
- config;
- contas, categorias, centros de custo;
- lançamentos, rateio, parcelas, baixas;
- transferências;
- linhas do extrato do banco (OFX) e conciliações;
- DDA e histórico de cobrança.

Todas têm RLS ligada e nenhuma política. Ninguém lê nem grava direto: só pelas funções.

**2 visões:**
- `fin_parcelas_v`: saldo e situação de cada parcela;
- `fin_mov`: dinheiro que entrou e saiu de cada conta.

**Funções `fin2_*`:** só a gestão. A leitura devolve nada para quem não é da gestão. A gravação recusa e, quando grava, registra um evento `fin.*` na mesma transação.

**Nada é apagado:**
- excluir um lançamento grava `excluido_em`, quem e motivo;
- estornar um pagamento grava `estornada_em` e o motivo;
- desfazer uma conciliação grava `desfeito_em`;
- apagar de verdade, só categoria ou centro de custo nunca usados.

### App: `app.html`
- Menu › Financeiro ganha abas, só para a gestão:
  - A pagar e A receber;
  - Extrato, Fluxo de caixa e Competência;
  - Inadimplentes;
  - Contas e conciliação;
  - Histórico e Cadastros.
- O **Resumo** continua o de antes, lendo a cópia do Conta Azul.
- O **menu master** (computador) ganhou os itens do Financeiro. Compras › Contas a pagar abre a aba nova.
- **Ajuda:** 6 perguntas novas na central "Como usar o app".
- **Catálogo de eventos:** todos os `fin.*` têm nome.
- **Quando a tela não aparece:** sem a migração no banco, ou no modo sem Supabase, o Financeiro continua como era, sem abas.

## 2. Fluxos de ponta a ponta (todos testados)

| Fluxo | O que acontece |
|---|---|
| Lançar despesa ou receita | À vista, parcelado (confere e muda data e valor de cada parcela) ou repete todo mês ou ano. Rateio por categoria e centro de custo. Avisa se já existe lançamento parecido. Pode nascer pago. |
| Informar pagamento | Total ou parcial (o resto continua em aberto), com juros, multa, desconto e tarifa em campos próprios. Não deixa pagar mais do que falta. |
| Estornar | O pagamento fica guardado como estornado, com o motivo, e a parcela volta a ficar em aberto. |
| Em lote | Marca várias contas e escolhe uma ação: pagar, agendar, desagendar, mudar datas ou mudar a conta. O app faz o que pode e diz o que não fez. |
| Transferência | Sai de uma conta e entra na outra no mesmo registro. Não é receita nem despesa, e no extrato aparece num total à parte. |
| Extrato e fluxo | Quitado entra na data do pagamento; em aberto, na previsão. O que já venceu fica marcado e fora do saldo. |
| Competência | Cada lançamento aparece uma vez, no mês em que aconteceu, com o total e o número de parcelas. |
| Inadimplentes | Receitas vencidas, agrupadas por cliente, com multa e juros calculados (só mostra). A tela tem 3 partes: Sem contato, Em andamento e Resolvidas. Renegociar e Dar como perda são baixas sem dinheiro. |
| OFX e conciliação | Importa o arquivo do banco, inclusive com acentos no padrão do Windows; o mesmo arquivo de novo não duplica nada. Concilia sozinho só o que é exato. Nas outras linhas, toque em: sugestão, Criar lançamento, É transferência ou Ignorar. Desfazer estorna o pagamento que a conciliação criou. |
| Histórico | Cada operação, com quem fez e quando. |
| Cadastros | Contas (saldo inicial, conta padrão, inativar), categorias em dois níveis, centros de custo. Configurações: quem é o oficial, multa e juros, conciliação automática, categoria padrão. |
| Espelho do Conta Azul | `fin2_espelho_ca()` copia da cópia que já existe (`ca_registros`). Grava só o que mudou e, rodando de novo, não duplica. O que veio de lá fica só para ler enquanto o Conta Azul for o oficial. |

## 3. Migrações e configurações

**031** (só acrescenta): aplicada em produção em 10/12/2026, em 4 partes, com autorização.

**032** (só tira permissão): aplicada logo depois, com autorização. O Supabase dá permissão de executar a quem está logado em toda função nova; as 11 auxiliares agora ficam só para as `fin2_*`.

**Conferido em produção:**
- o corpo das 48 funções é igual ao arquivo testado (md5);
- as tabelas estão vazias;
- o banco foi de 241 para 242 MB;
- as funções antigas do Resumo e os horários automáticos não mudaram;
- simulando alguém da gestão, cadastros, contas a pagar, extrato e fluxo responderam.

**Espelho em produção (10/12/2026, autorizado):**
- `fonte` passou para `conta_azul` (registrado no histórico);
- 1ª rodada: 30 contas, 10.381 lançamentos, 13.136 parcelas, 12.012 pagamentos, 11.004 linhas de rateio e 1.019 transferências, em 7,9 s;
- 2ª rodada: nenhum lançamento, parcela, pagamento ou transferência novo ou mudado (não duplicou), mas 1.520 linhas de rateio refeitas;
- banco de 242 para 257 MB; tabelas do financeiro com 16 MB, sem linhas mortas.

**Conferência com a cópia do Conta Azul (só leitura):**

| | Conta Azul | App |
|---|---|---|
| Parcelas a receber | 7.370, R$ 7.668.133,02 | 7.370, R$ 7.668.133,02 |
| Parcelas a pagar | 5.766, R$ 5.551.866,61 | 5.766, R$ 5.551.866,61 |
| Em aberto a receber | R$ 260.364,98 | R$ 441.881,23 |
| Em aberto a pagar | R$ 743.708,03 | R$ 738.392,28 |

**Causas da diferença, corrigidas na 033 (`033_espelho_valor_bruto.sql`, só substitui a função `fin2_espelho_ca`):**
1. No Conta Azul, `valor_liquido = valor_bruto + juros + multa − desconto − tarifa`: o `valor_bruto` é o principal. O espelho tirava os juros do bruto de novo, e o valor da parcela vinha do "total" da lista, que numa parcela paga com juros já inclui os juros e desconta a tarifa. Resultado: 153 parcelas pagas apareciam como "parcial" (R$ 10.053,31). A 033 usa o valor original da parcela (`valor_bruto` da composição) e o `valor_bruto` como principal da baixa.
2. 393 contas "perdidas" no Conta Azul ainda sem o detalhe (R$ 194.517,73) apareciam em aberto, e portanto nos inadimplentes. A 033 lança uma perda provisória, que sai sozinha quando o detalhe chega ou quando a perda é desfeita lá.
3. Rateio refeito a cada rodada: o rateio do Conta Azul é do lançamento inteiro e o app o ajusta ao valor que tem; a comparação usava o valor sem ajuste. A 033 compara na mesma proporção. Com o valor certo das parcelas, só 39 lançamentos ficam com o rateio diferente do valor.

**Efeito previsto da 033 no banco (confirmado na aplicação):** uma vez, atualiza o valor de 2.155 parcelas e 274 pagamentos, refaz o rateio dos lançamentos cujo valor muda e lança 393 perdas provisórias. Nada é apagado, e `ca_registros` não muda. Ainda sobram 3 parcelas com dado estranho no próprio Conta Azul (uma quitada só por desconto, uma com tarifa na parcela, uma com o pagamento repetido).

**Aplicação da 033 (11/12/2026, autorizada):**
- a função no banco é igual ao arquivo (md5) e as permissões não mudaram;
- 1ª rodada: 1.416 lançamentos, 2.155 parcelas e 274 pagamentos corrigidos, 1.716 linhas de rateio refeitas, em 8,4 s;
- 2ª rodada: zero em tudo (o rateio não é mais refeito), em 36 s;
- banco de 257 para 258 MB; tabelas do financeiro com 17 MB;
- depois: em aberto a pagar R$ 743.708,03 (igual ao Conta Azul); a receber R$ 260.477,68 contra R$ 260.364,98 (os R$ 112,70 são a parcela quitada só por desconto, R$ 45, e a tarifa na parcela, R$ 67,70); perdas R$ 201.041,23 (igual).

**034 (espelho toda noite):** `financeiro-espelho-noite` às 06:20 UTC (03:20 em Brasília), 30 minutos depois da cópia da noite do Conta Azul. Só grava o que mudou.

**Proteção do plano grátis:**
- o espelho e a importação de OFX não gravam nada acima de 420 MB (`fin_cabe()`);
- cada arquivo OFX pode ter no máximo 5000 linhas;
- o app só consulta com a aba aberta.

Estimativa do espelho: de 12 a 20 MB.

## 4. Testes e resultados

`tests/financeiro-proprio.test.js`: 141 conferências, todas passando (9 delas falham com o espelho antigo). O teste tem duas partes:
- **Banco:** PGlite com a 031, a 032 e a 033, imitando as permissões padrão do Supabase. Os dados do Conta Azul do teste seguem o formato real (total da lista com juros, `valor_bruto` como principal, conta perdida sem detalhe).
- **Tela:** o app de verdade no navegador, ligado a esse banco, no celular (360×640) e no computador.

Todos os testes do app também passaram (`tests/rodar-todos.sh`).

Itens da lista de validação pedida:

| Pedido | Onde está conferido |
|---|---|
| Despesa parcelada com baixa parcial e quitação | "baixa parcial: fica parcial, falta R$ 133,33"; "quitação: saldo zero; juros e multa não entram no principal"; telas "pagamento parcial" e "volta para o lançamento" |
| Receita com desconto ou acréscimo | "receita com desconto: o desconto quita a parcela inteira"; "500 − 20 de desconto − 1,50 de tarifa = 478,50; 200 + 3 de juros + 4 de multa = 207" |
| Transferência no total consolidado | "transferência não muda o total consolidado nem conta como receita ou despesa"; tela "transferência não conta como saída e aparece à parte" |
| Competência em mês diferente do pagamento | "a Venda prazo é de novembro na competência e de dezembro no extrato" |
| Vencido em inadimplentes | "vencida há 20 dias aparece em inadimplentes; a que não venceu, não" |
| OFX repetido sem duplicar | "OFX importado duas vezes: a segunda não duplica nada"; "FITID repetido dentro do mesmo arquivo: entra uma vez" |
| Conciliação e reversão | "a mesma linha do banco não concilia duas vezes"; "desfazer a conciliação estorna a baixa que ela criou"; "com o pagamento informado à mão, a sugestão é ligar a ele (não pagar de novo)" |
| Vendas e compras sem duplicar | Espelho: "rodar de novo não duplica nem muda nada"; "chegou o detalhe: a baixa real entra e a provisória fica estornada"; venda vira 1 lançamento com origem "venda" e não se exclui pelo app |
| Permissões | "quem não é da gestão não lê nem grava"; "sem login não chama nada; logado chama só as fin2_"; "escritório não vê o financeiro" |
| Celular e computador | Letra de 16px, alvos de 48px e nada sai da tela de 360 em cada formulário e lista; fluxo e contas a receber no computador; prints em 360×640 |

## 5. Regras adotadas onde o relatório de engenharia reversa tinha lacunas
1. **O que conta como valor pago:**
   - o principal abatido fica separado de juros, multa, desconto e tarifa;
   - para receita, o que entra na conta = principal + juros + multa − desconto − tarifa;
   - para despesa, o que sai = principal + juros + multa − desconto + tarifa.
2. **Agendado** é só uma marca: não quita e não entra em "pagos".
3. **Vencida** não fica gravada: é a parcela em aberto com vencimento antes de hoje (horário de Brasília).
4. **Recorrência:** gera todas as ocorrências na hora, sem tarefa em segundo plano, então não duplica. Editar ou excluir "esta e as próximas" não mexe nas já pagas.
5. **Renegociação** cria um lançamento novo, fora da competência para não contar duas vezes. As parcelas originais ficam "renegociadas", sem dinheiro.
6. **Juros dos inadimplentes:** juros simples, proporcionais por dia, mais a multa, como em Configurações. O app só mostra; quem cobra é a pessoa.
7. **Conciliação automática:** só quando há um único candidato exato (mesmo valor e mesma data). O resto fica como sugestão.
8. **Sem detalhe do Conta Azul:** o pagamento entra com data aproximada e é trocado sozinho quando o detalhe chega. A conta perdida lá entra como perda provisória, pelo mesmo critério.
9. **Valores do Conta Azul:** o `valor_bruto` é o principal; juros, multa, desconto e tarifa ficam nos campos próprios (`valor_liquido = bruto + juros + multa − desconto − tarifa`).

## 6. Pendências e integrações externas
- **035 aplicada (11/12/2026, com autorização):** a função da DRE foi substituída e a classificação aprovada foi gravada (25 categorias, 8 delas Fora da DRE; 25 eventos `fin.dre.categoria` com a observação da aprovação). Nenhuma categoria usada desde 2025 ficou sem linha. O banco continuou com 258 MB.
- **Cópia de segurança:**
  - a cópia no Google Drive nunca foi ligada; recomendo ligar antes de usar o financeiro de verdade (Ajustes › Cópias de segurança);
  - as tabelas `fin_*` entram na cópia semanal desde 11/12/2026 (função `copia-drive` versão 2, publicada com autorização). Só funciona depois que o Drive for ligado.
- **Espelho automático:** ligado (034), toda noite às 03:20. Para desligar: `select cron.unschedule('financeiro-espelho-noite')`.
- **A DRE e o Resumo** continuam lendo a cópia do Conta Azul. Passar para a base nova é uma etapa seguinte.
- **Compras:** a Lista de compras não tem valores, então não gera conta a pagar sozinha. Isso fica documentado.
- **Precisam de contrato e credenciais, por isso não foram feitos:**
  - pagar ou receber pelo banco;
  - emitir boleto, Pix ou link de cartão;
  - DDA (boletos contra o CNPJ);
  - enviar cobrança ao cliente.

  A tela de Contas diz isso claramente, sem fingir. A estrutura está pronta: tabela `fin_dda`, multa e juros em Configurações.
- **Decisões antigas (11/12/2026):**
  - migração 015: fica como está; as vendas novas continuam vindo pelo GitHub (decisão da gestão);
  - categorias sem linha na DRE: 25 categorias classificadas pela gestão ("Profisisonal (Morfose)", R$ 1,14 milhão desde 2025, vai para Receita de vendas; retiradas, antecipações e empréstimos ficam "Fora da DRE"). A tela "Onde cada categoria entra" (035) deixa mudar depois;
  - horário antigo `conta-azul-cofre-parcelas`: desligado em 11/12/2026, com autorização (o `conta-azul-cofre-parcelas-rateio` busca tudo o que ele buscava). Religar: a linha `cron.schedule` da 025.
