# Financeiro próprio (migração 031)

Razão financeiro do app, no banco (tabelas `fin_*`), para substituir aos poucos o Conta Azul. Todas as telas do
Financeiro leem esta base; quem muda dado é sempre uma função do banco (`fin2_*`), que valida, grava e registra o evento
na tabela `eventos` (só acrescenta), na mesma transação.

## Objetos

| Tabela | O que é | Observação |
| --- | --- | --- |
| `fin_config` | uma linha: fonte (`app` ou `conta_azul`), cobrança (multa, juros), conciliação automática, categorias padrão | |
| `fin_contas` | onde o dinheiro mora: corrente, poupança, caixinha, dinheiro, cartão, investimento, recebimento, outra | saldo inicial com data; uma conta padrão; inativar em vez de apagar |
| `fin_categorias` | receita ou despesa, no máximo dois níveis (grupo › categoria) | apagar só se nunca usada; senão inativar |
| `fin_centros` | centro de custo, lista plana | idem |
| `fin_lancamentos` | a receita ou despesa: competência, pessoa, descrição, valor total, origem, código de referência, recorrência | excluir = `excluido_em` (fica guardado) |
| `fin_rateio` | categoria × centro de custo × valor de cada lançamento | soma = valor do lançamento |
| `fin_parcelas` | vencimento, previsão, valor, conta, forma, agendado | soma das parcelas = valor do lançamento |
| `fin_baixas` | cada pagamento/recebimento (ou perda, ou renegociação) de uma parcela | estornar = `estornada_em` (fica guardado) |
| `fin_transferencias` | saída de uma conta e entrada em outra, no mesmo registro | não é receita nem despesa |
| `fin_banco` | linha do extrato do banco (OFX) | `(conta, fitid)` é único: importar o mesmo arquivo de novo não duplica |
| `fin_conc` | ligação linha do banco ↔ baixa ou transferência | desfazer = `desfeito_em` |
| `fin_dda` | boleto registrado contra o CNPJ (quando houver provedor) | sem provedor fica vazio |
| `fin_cobranca` | histórico de cobrança de uma parcela (contato, lembrete registrado, renegociação) | |

## Regras adotadas (decisões do app, não copiadas do Conta Azul)

1. **Dinheiro** em `numeric(14,2)`. Divisão em parcelas e rateio: arredonda para centavos e a diferença vai para a
   última parcela (ou a última linha do rateio).
2. **Datas diferentes:** competência (do lançamento, mês a que pertence), vencimento (da parcela), previsão (da parcela;
   vazia = vencimento) e data da baixa (quando o dinheiro saiu ou entrou).
3. **Saldo da parcela** = valor − soma das baixas não estornadas. Situação: `aberta` (saldo > 0), `quitada`
   (saldo = 0), e no meio `parcial` (aberta com alguma baixa). **Vencida** não é guardada: é aberta com vencimento antes
   de hoje. **Agendado** é só um marcador: não quita nada.
4. **Baixa:** `valor` é quanto da parcela foi abatido; `juros`, `multa`, `desconto` e `taxa` (tarifa) ficam separados.
   Total pago = valor + juros + multa − desconto. O que entra na conta (receita) = total − taxa; o que sai da conta
   (despesa) = total + taxa. Assim juros, multa, desconto e tarifa não são contados duas vezes. Não pode abater mais
   que o saldo.
5. **Perda e renegociação** são baixas sem dinheiro (`tipo` = `perda` ou `renegociacao`): zeram o saldo, não entram no
   caixa. Renegociar cria um lançamento novo com as parcelas combinadas e guarda de quais parcelas veio.
6. **Transferência** é um registro só, com conta de origem e de destino: aparece dos dois lados no extrato e no fluxo
   e se anula no total de todas as contas. Não entra em a pagar, a receber nem competência. Não exige mesmo CNPJ
   (isso era regra de uma conta específica do Conta Azul).
7. **Recorrência:** gera todas as ocorrências na hora (cada uma é um lançamento com 1 parcela, numerado n/total), sem
   tarefa em segundo plano, então não duplica. Excluir: só esta, ou esta e as próximas (sem baixa).
8. **Parcelado:** vencimento da parcela n = 1º vencimento + (n − 1) × intervalo em dias (padrão 30), ou mesmo dia do
   mês seguinte se o intervalo for "mensal".
9. **Extrato:** quitado entra na data da baixa; aberto entra na previsão (ou vencimento). Saldo = saldo inicial das
   contas + baixas + transferências até a linha; os abertos ainda não vencidos entram no saldo previsto; os abertos já
   vencidos aparecem marcados e **não** entram no saldo.
10. **Fluxo de caixa:** realizado = baixas e transferências. Previsto = realizado até hoje + abertos com previsão de hoje
    em diante. Saldo final = anterior + recebimentos − pagamentos + entradas − saídas.
11. **Competência** mostra o lançamento uma vez, com o valor total e o número de parcelas.
12. **Inadimplentes:** parcelas de receita abertas com vencimento antes de hoje, de qualquer mês, por cliente. Valor
    atualizado usa a multa e o juros (ao mês, proporcional por dia, juros simples) de Configurações › Cobrança; se não
    configurado, mostra só o valor da parcela.
13. **Conciliação:** a linha do banco liga a uma parcela aberta (cria a baixa, origem `conciliacao`), a uma baixa já
    feita ou a uma transferência; ou vira lançamento novo. Uma linha do banco só pode ter uma ligação ativa e uma baixa
    só pode estar ligada a uma linha: não registra duas vezes. Desfazer a conciliação estorna a baixa que ela criou (ou
    só desliga, se a baixa já existia). Sugestão: exata = mesmo valor e mesma data (vencimento/previsão);
    aproximada = mesmo valor e até N dias (padrão 5).
14. **Quem pode:** só a gestão (`eh_gestao`). Cada banco é de uma confecção só (não há mistura entre empresas no mesmo
    banco).

## Conta Azul durante a troca

- `fin2_espelho_ca()` copia da cópia do Conta Azul (`ca_registros`) para `fin_*`, com `origem = 'conta_azul'` e
  `ext_id` único: rodar de novo atualiza, não duplica. Lançamento de venda vem com origem da venda e o número.
- Com `fonte = 'conta_azul'`: o que veio do Conta Azul fica só para ver no app (muda-se no Conta Azul e o espelho traz).
  O que for lançado no app pode tudo. Antes de criar, o app avisa se já existe lançamento parecido (mesmo valor e
  vencimento próximo), para não lançar duas vezes.
- Com `fonte = 'app'` (padrão para fábrica nova): o espelho não roda e tudo é do app, inclusive o que veio do Conta Azul.

## Extrato pelo Pluggy (migração 036)

- O Pluggy (Open Finance) entrega o extrato: a gestão liga o banco uma vez na janela do Pluggy e escolhe, para cada conta do
  banco, a conta do app que recebe o extrato. Uma conta do app recebe de uma só conta do banco.
- A função `pluggy` do Supabase busca as transações lançadas de vez (pendentes não) da data escolhida (padrão: 30 dias) ou de 7 dias
  antes da última linha trazida, até hoje, e grava com `fin2_ofx_importar` (mesma regra 13: não duplica, concilia sozinho o exato).
  FITID = `pluggy:<id da transação>`. Saída do banco (DEBIT) é negativa. A descrição ganha o nome de quem pagou ou recebeu.
- Toda noite (03:40) e no "Buscar extrato agora". Banco que pediu senha de novo aparece com "Precisa de você" e "Ligar de novo".
- Desligar apaga a ligação no Pluggy e marca desligada no app; as linhas que já vieram ficam.
- Numa conta que recebe pelo Pluggy, não se importa também o OFX (os FITIDs são diferentes: as linhas viriam duas vezes).

## Categoria lembrada (migração 036)

- Ao conciliar uma linha do banco com um pagamento (criado na hora, automático ou que já existia), o app guarda a categoria de
  maior valor no rateio e o centro de custo, pela chave da descrição: maiúsculas, sem acento, sem números nem sinais.
- Só lembra se sobrar uma palavra que diga quem é (não só "PIX ENVIADO" ou "PAGAMENTO BOLETO"). Receita e despesa à parte.
- Na próxima linha esperando com a mesma chave: "Categoria de costume" no cartão, e "Criar lançamento" já vem com ela.
- Vale a última usada: escolheu outra, a próxima sugestão é a nova (evento `fin.categoria.lembrada` com o antes).


- **DDA:** precisa de um banco ou provedor com consulta de DDA (API) e credenciais da empresa. A tabela `fin_dda` e
  "Cadastrar despesa do boleto" já funcionam quando chegarem boletos.
- **Boleto, Pix e link de cartão:** precisa de um provedor de cobrança (banco com API de cobrança ou intermediador),
  contrato e credenciais. Hoje o app só guarda a multa e o juros e calcula o valor atualizado.
- **Lembrete ao cliente:** o app não envia nada sozinho; "Copiar mensagem" copia um texto pronto para a própria pessoa
  mandar (pelo WhatsApp, por exemplo), e "Registrar contato" guarda que a cobrança foi feita.
- **Pagar pelo banco:** precisa de provedor e contrato. O extrato já pode chegar sozinho pelo Pluggy (migração 036); sem ele, importar OFX.
