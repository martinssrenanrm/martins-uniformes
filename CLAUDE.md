# Martins Pro: instruções para quem mexe neste projeto

O sistema inteiro está em `app.html`. Antes de mudar qualquer coisa, leia `README.md` e `DADOS.md`: onde ficam os dados e o que nunca pode ser perdido.

## Usabilidade (obrigatório)

**Público:**
- Hoje usam a Helena (dona e encarregada, ~60 anos, principal usuária, celular na fábrica), o Roger (vendas e rua) e as vendedoras (computador).
- Depois, as costureiras (~60 anos, Android simples com letra aumentada, vista cansada, pressa, medo de "apertar errado").
- Pense sempre na **Dona Cida**: se ela não entende a tela, a tela falhou.

**Regras:**
1. **Toda tela nova, função nova ou mudança de interface** segue `docs/ux/GUIA-USABILIDADE.md`: letra de 16px ou mais, alvos de 48px ou mais, palavras da equipe, uma ação principal, confirmação no que não tem volta.
2. **Ao terminar qualquer mudança de interface:**
   - aplique o **Teste da Dona Cida** (seção 7 do guia) nas telas alteradas;
   - tire prints em 360×640;
   - mostre o resultado ao Nico.
3. **Sem mudança brusca em tela que já está em uso:**
   - classifique o risco de estranhamento (baixo, médio ou alto);
   - não mude o visual e o fluxo da mesma tela ao mesmo tempo;
   - não mude de lugar botão usado todo dia sem aprovação;
   - trabalhe em ondas pequenas aprovadas (`docs/ux/PLANO-DE-ONDAS.md`);
   - registre cada onda em `docs/ux/NOVIDADES-PARA-EQUIPE.md`.
4. **Nenhuma função é adicionada ou removida** numa onda de usabilidade. Função nova é pedido separado.
5. **Central "Como usar o app" (lista `FAQ` em `app.html`):** toda função nova, botão renomeado ou tela mudada atualiza as perguntas e respostas no mesmo commit. Rode `tests/ajuda.test.js`.

## Produto para várias confecções (obrigatório)

A Martins é o primeiro cliente, não o produto. O mesmo código vai servir outras confecções de roupas e acessórios.

**Antes de implementar um pedido, classifique:**
1. **Dado** (tecido, fornecedor, tempo de etapa): já cabe em cadastro. Não mexa no código; ensine onde fica.
2. **Regra que outra fábrica faria diferente** (quem faz a arte, o que trava o corte): vira opção de configuração, com padrão neutro.
3. **Função que só alguns clientes querem**: vira módulo liga/desliga.
4. **Melhoria que serve a todos**: núcleo, sem nome de cliente.

**Nunca no código (o teste `cliente-novo` confere):**
- nome de pessoa, e-mail real, id de pedido ou de produto de um cliente na lógica;
- atualização de dados que mude conteúdo (só formato) ou que rode a cada abertura re-impondo dado apagado. Atualização nova = novo item no fim de `MIGRACOES` (v = último + 1); roda uma vez por banco e fica registrada em `schema`;
- acesso fixo. Os primeiros acessos vêm de `clientes/<id>.json` (`admins`), só quando o banco não tem nenhum usuário.

**Arquitetura (ler antes de mexer): docs/ARQUITETURA.md.** Resumo: estado (docs, sincroniza) ≠ eventos (tabela eventos, só acrescenta, não sincroniza) ≠ métricas (views no banco). Toda operação de negócio registra um evento na **função que muda o dado** (`ev()`/`evEtapa()`), com nome do catálogo `EV_TIPOS`; corrigir ou desfazer gera evento novo, nunca apaga. O evento guarda a fotografia do momento (etapa, tempo padrão, máquina).

Sincronização com o banco: só pelos sinais (`docs_sinal`, ver docs/SUPABASE.md › Tráfego). Nunca baixar coleções inteiras em intervalo nem ouvir a tabela `docs` inteira: estourou a cota do plano grátis em 10/2026.

Insumos têm duas classificações separadas: **o que trava a produção** (tecido em metros trava o corte; o resto trava costura/acabamento) e **quem compra** (`catIns`: padrão tecido = metros, aviamento = resto; cada fábrica muda por item em `state.catIns`, chave = nome sem a cor). Não misture as duas.

Textos que citam quem procurar usam `SUPORTE()`, `gestoresTxt()` e `NOME_EMP()`. Dados de demonstração ficam só em `seed()` e são marcados com `exemplo:true`.

## Testes
Todos de uma vez: `NODE_PATH=$(npm root -g) bash tests/rodar-todos.sh`. O GitHub roda todos a cada envio para a main e **só publica se passarem** (e se `site/` foi gerado do `app.html` atual).

```
NODE_PATH=$(npm root -g) node tests/sincronia.test.js
NODE_PATH=$(npm root -g) node tests/corrigir-pedido.test.js
NODE_PATH=$(npm root -g) node tests/dados-persistem.test.js
NODE_PATH=$(npm root -g) node tests/mockup-original.test.js
NODE_PATH=$(npm root -g) node tests/ajuda.test.js
NODE_PATH=$(npm root -g) node tests/pausar-dividir.test.js
NODE_PATH=$(npm root -g) node tests/supabase.test.js
NODE_PATH=$(npm root -g) node tests/cancelar-pedido.test.js
NODE_PATH=$(npm root -g) node tests/importar-ficha.test.js
NODE_PATH=$(npm root -g) node tests/feriados-entrega.test.js
NODE_PATH=$(npm root -g) node tests/modelagem-tecidos.test.js
NODE_PATH=$(npm root -g) node tests/etiquetas.test.js
NODE_PATH=$(npm root -g) node tests/ciclo.test.js
NODE_PATH=$(npm root -g) node tests/cliente-novo.test.js
NODE_PATH=$(npm root -g) node tests/setores-escritorio.test.js
NODE_PATH=$(npm root -g) node tests/minha-vez.test.js
NODE_PATH=$(npm root -g) node tests/tempos-padrao.test.js
NODE_PATH=$(npm root -g) node tests/cortar-junto.test.js
NODE_PATH=$(npm root -g) node tests/bloco2-martins.test.js
NODE_PATH=$(npm root -g) node tests/etapas-produto.test.js
NODE_PATH=$(npm root -g) node tests/fichas-trello.test.js
NODE_PATH=$(npm root -g) node tests/escritorio-fora.test.js
NODE_PATH=$(npm root -g) node tests/conta-azul.test.js
NODE_PATH=$(npm root -g) node tests/audios-2310.test.js
NODE_PATH=$(npm root -g) node tests/audios-2610.test.js
NODE_PATH=$(npm root -g) node tests/pedido-mf.test.js
NODE_PATH=$(npm root -g) node tests/insumos-correcoes.test.js
NODE_PATH=$(npm root -g) node tests/terc-pessoa.test.js
NODE_PATH=$(npm root -g) node tests/lista-compras.test.js
NODE_PATH=$(npm root -g) node tests/anexos.test.js
NODE_PATH=$(npm root -g) node tests/audios-2910.test.js
NODE_PATH=$(npm root -g) node tests/eventos.test.js
NODE_PATH=$(npm root -g) node tests/desfazer-pedidos.test.js
NODE_PATH=$(npm root -g) node tests/permissoes.test.js   # PGLITE=<pasta> testa também a migração 011
NODE_PATH=$(npm root -g) node tests/hoje.test.js
NODE_PATH=$(npm root -g) node tests/sugestoes.test.js
NODE_PATH=$(npm root -g) node tests/celular.test.js
NODE_PATH=$(npm root -g) node tests/feito-hoje.test.js
NODE_PATH=$(npm root -g) node tests/entregas-semana.test.js
NODE_PATH=$(npm root -g) node tests/ficha-outras.test.js
NODE_PATH=$(npm root -g) node tests/tipo-cliente.test.js   # PGLITE=<pasta> testa também a migração 012
NODE_PATH=$(npm root -g) node tests/terc-atrasado.test.js
NODE_PATH=$(npm root -g) node tests/toque-perdido.test.js   # sincronia: o 1º toque depois de abrir chega ao banco
NODE_PATH=$(npm root -g) node tests/venda-vira-pedido.test.js   # PGLITE=<pasta> testa também as migrações 013 e 014
NODE_PATH=$(npm root -g) node tests/custo-produto.test.js   # custo por peça, só gestão; PGLITE=<pasta> testa também a migração 016
NODE_PATH=$(npm root -g) node tests/quadro.test.js   # Pedidos › Quadro: coluna calculada pela produção, etiquetas, checklist, histórico, 360×640
NODE_PATH=$(npm root -g) node tests/arquivos-pedido.test.js   # arquivos com quem enviou, versões, link, tirados com registro, arrastar; comentários com aviso
NODE_PATH=$(npm root -g) node tests/quadro-fase3.test.js   # cartão no QR sem login, avisos "Para você", calendário, Caixa de entrada, importar do Trello
NODE_PATH=$(npm root -g) node tests/auditoria-correcoes.test.js   # correções da auditoria: QR, quadro em 8 tamanhos de tela com ~90 pedidos, cartões, avisos, Trello, arquivos fechados
NODE_PATH=$(npm root -g) node tests/edicao-simultanea.test.js   # duas pessoas no mesmo pedido: nada some (mescla3; migração 019)
NODE_PATH=$(npm root -g) node tests/venda-faturada-auto.test.js   # venda faturada vira pedido sozinha, esperando conferência (Ajustes › Partes do app)
node tests/conta-azul-funcao.test.js   # função conta-azul do Supabase: token, trava, busca, peças e vendedor (vendas e orçamentos)
node tests/conta-azul-cofre.test.js   # função conta-azul-cofre: medir, carga completa em pedaços, noite, conferência, parcelas (baixas e rateio); PGLITE=<pasta> testa também as migrações 020 e 025
node tests/copia-drive.test.js   # função copia-drive: ligar no Google, cópia do dia conferida e comprimida, dados extras semanais, nada apagado
NODE_PATH=$(npm root -g) node tests/financeiro.test.js   # menu › Financeiro (só gestão, só leitura): a receber/a pagar, atrasados, entrou e saiu (caixa do mês, por conta), DRE por competência e centro de custo; PGLITE=<pasta> testa também as migrações 024, 026, 027 e 028
NODE_PATH=$(npm root -g) node tests/pluggy.test.js   # extrato pelo Pluggy (função pluggy, Pluggy falso) e categoria lembrada na conciliação; PGLITE=<pasta> testa a migração 036
NODE_PATH=$(npm root -g) node tests/copia-drive-tela.test.js   # Ajustes › Cópias de segurança › Google Drive (só gestão), volta do Google, restaurar .json.gz
NODE_PATH=$(npm root -g) node tests/relatorio-vendas.test.js   # Financeiro › Vendas e orçamentos (só gestão) e Escritório › Orçamentos em aberto que viram pedido; PGLITE=<pasta> testa também a migração 029
NODE_PATH=$(npm root -g) node tests/menu-master.test.js   # menu master no computador (só master): Início, Favoritos, Frente de caixa, Produtos no Conta Azul, Tornar master; PGLITE=<pasta> testa também a migração 030
NODE_PATH=$(npm root -g) node tests/financeiro-proprio.test.js   # Financeiro próprio (só gestão): lançar, parcelar, pagar em parte, estornar, lote, transferência, extrato, fluxo, competência, inadimplentes, OFX e conciliação, histórico, cadastros, 360×640 e computador; PGLITE=<pasta> testa também as migrações 031, 032 e 033
NODE_PATH=$(npm root -g) node tests/dre-categorias.test.js   # DRE › Onde cada categoria entra (só gestão): escolha do app antes da do Conta Azul, Fora da DRE fora dos totais, voltar para a do Conta Azul, histórico, 360×640; PGLITE=<pasta> testa a migração 035 com a 028 e a 031
```

Conferência histórico × peças em produção (só lê): `tools/conferir-toques.sql`. Tem que dar zero linhas nos toques novos.

## Supabase (endereço próprio)

O mesmo `app.html` roda no Claude (sem `window.MARTINS_SB`) e no Supabase (com `window.MARTINS_SB`, gerado por `tools/build.js`). Toda mudança no banco ou no login precisa passar nos dois modos. Roteiro completo em `docs/SUPABASE.md`.
