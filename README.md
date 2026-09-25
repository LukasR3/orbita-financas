# Órbita — finanças pessoais

Aplicação local em português do Brasil, feita no projeto existente com Next.js 16, React 19, TypeScript e Tailwind CSS 4. Sem login, banco remoto ou integrações externas.

## Rodar localmente

Use Node.js 22.6 ou superior (validado com Node 24) e npm.

```bash
npm install
npm run dev
```

Abra http://localhost:3000. Para executar a versão de produção localmente:

```bash
npm run build
npm start
```

Nenhuma publicação é necessária. Mantenha o mesmo navegador e endereço (incluindo protocolo, host e porta) para acessar o mesmo armazenamento.

## Uso

### Fixos do mês

A tela inicial concentra salário, vale-alimentação, rendimentos, contas, aluguel, assinaturas e outros valores recorrentes.

- Escolha o mês e clique em **Adicionar valor fixo**.
- Preencha tipo, valor, descrição e categoria. Fixos são valores do orçamento mensal, sem campo de situação.
- Não é necessário escolher um dia: o cadastro inicia no primeiro dia do mês selecionado e repete nos meses seguintes.
- O dashboard de fixos não exige marcar pagamentos ou recebimentos.
- Entradas fixas e despesas fixas incluem todos os valores cadastrados no mês. **Sobra após os fixos** é a diferença dos dois totais do mês; não inclui saldo anterior nem lançamentos pontuais.
- Os gráficos mostram exclusivamente os fixos: evolução de seis meses com a diferença do mês em destaque e distribuições separadas de entradas e gastos, com nome e valor de cada lançamento.
- Editar altera apenas a parcela do mês selecionado. Excluir permite remover uma parcela ou, após a confirmação, a série inteira e seu histórico.

Vale-alimentação é tratado como uma entrada no orçamento. Esta versão não separa carteiras nem restringe o uso de benefícios por categoria.

### Categorias e controles

Ao adicionar ou editar um valor fixo, use **Categoria** para escolher um badge. **+ Nova** cria uma categoria; **Editar categoria** muda o nome e a cor da selecionada; **Excluir categoria** pede confirmação e transfere os lançamentos que a usam para **Outros**. As categorias originais também podem ser editadas ou excluídas. **Outros** permanece como categoria de apoio: sua cor pode mudar, mas ela não pode ser renomeada ou excluída. As alterações são salvas no IndexedDB e nos backups; backups antigos continuam compatíveis. Nomes duplicados e cores inválidas são rejeitados.

Dropdowns e calendários de mês e data são próprios da aplicação. Use Tab para navegar, setas para percorrer opções, Enter para escolher e Escape para fechar o menu sem fechar o formulário.

### Pontuais

A aba **Pontuais** guarda compras, extras e imprevistos, com data, situação, busca e filtros por mês e tipo. Não é preciso escolher categoria para esses lançamentos; os novos são guardados internamente em **Outros**. Categorias de lançamentos antigos continuam preservadas nos dados e backups. Seus gráficos mostram apenas os lançamentos pontuais.

O resumo **Saldo atual total** desta aba reúne fixos e pontuais:

- **Saldo atual da conta:** saldo inicial + entradas realizadas − saídas realizadas, até hoje. Compras/estornos no cartão não movimentam a conta; transferências próprias movimentam a conta sem representar renda/despesa.
- **Projeção:** saldo inicial + movimentações da conta realizadas/previstas até o fim do mês. Faturas do cartão não são estimadas.
- Em um mês passado, a projeção é referente ao encerramento daquele mês; o saldo atual continua sendo o de hoje.
- Um lançamento futuro não pode ser marcado como realizado pelo formulário.

Novos fixos entram na projeção como orçamento previsto; não são automaticamente convertidos em movimentações realizadas. Situações antigas são preservadas na edição e na importação. Os lançamentos pontuais continuam com situação realizado/previsto.

Em **Pontuais**, clique em **Ajustar saldo atual** e informe o valor que aparece na sua conta. A Órbita recalcula a base do saldo para igualar o valor exibido ao saldo informado, sem criar renda/despesa nem alterar os lançamentos. A importação de CSV nunca ajusta esse saldo automaticamente. O acesso a **Backup** fica no menu principal.

## Recorrências e valores

Valores são armazenados como centavos inteiros. Digite `125,90` ou `1.250,00`.

Uma série é armazenada uma única vez. As parcelas mensais são calculadas com uma chave estável composta pelo identificador da série e mês. Alterações e exclusões são exceções dessa parcela; não são lançamentos adicionais. Confirmar uma previsão substitui sua situação sem duplicar o valor. Somente a primeira parcela pode herdar a situação realizada da série; as seguintes começam previstas.

Recorrências com dias 29, 30 e 31 (por exemplo, em backups compatíveis) usam o último dia nos meses curtos e retornam ao dia original depois. Séries com data final respeitam esse limite. A interface simplificada cria séries no dia 1, sem data final; é possível excluir a série ou parcelas individuais.

## Backup e privacidade

Todos os registros ficam no **IndexedDB do navegador**, no banco `orbita-financas`. Não são enviados para um servidor. A aplicação não usa fontes ou serviços externos em execução.

### Exportar

1. Clique em **Backup** no menu principal.
2. Selecione **Exportar backup JSON**.
3. Guarde o arquivo em um local seguro. Ele contém saldo inicial, lançamentos, séries, exceções, categorias, faturas e histórico de importações.

O arquivo contém informações financeiras em texto legível, sem criptografia.

### Importar

1. Abra **Backup** e selecione um JSON exportado pela aplicação (até 5 MB).
2. O arquivo é validado quanto à versão, valores, datas, categorias, identificadores e referências de recorrência.
3. Confira a quantidade de lançamentos/séries e o saldo inicial.
4. Clique em **Confirmar substituição**. Até essa confirmação, os dados atuais não mudam.

A importação substitui tudo; não mescla registros. Exporte uma cópia antes. Limpar dados do site, usar navegação privada ou trocar navegador/dispositivo pode remover ou tornar indisponível seu histórico.

Gravações são transacionais. Se outra aba salvar primeiro, a aba desatualizada pede recarregamento para evitar sobrescrever essa alteração.

## Validação

```bash
npm test
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

- Testes unitários: precisão monetária, saldos, previsões atrasadas, recorrências, ano bissexto, fim de série, edição/exclusão sem duplicação e validação de backups.
- Testes no Chromium: cadastro de fixos sem datas, separação dos pontuais, totais, persistência após recarregar, edição por mês, exclusão com confirmação, backup e conflitos entre abas.
- O teste de interface usa localhost:3000, reaproveitando um servidor local disponível ou iniciando `npm run dev`.
- As capturas desktop e celular ficam em `test-results/` e não entram no Git.

## Organização

- `src/lib/finance.ts`: tipos, regras financeiras, recorrências e validação.
- `src/lib/storage.ts`: persistência IndexedDB e controle de revisão.
- `src/components/finance-app.tsx`: interface, abas e formulários.
- `src/components/controls.tsx`: dropdowns, calendários, badges e gestão de categorias dos fixos.
- `src/components/entries-pie.tsx`: distribuições de entradas e gastos por lançamento.
- `src/app/globals.css`: identidade escura, responsividade e detalhes roxos.
- `tests/`: testes de domínio e navegador.

A textura local em `public/organic.jpg` foi fornecida como referência visual e é usada apenas em um fundo decorativo.

## Importação manual do Nubank

### Exportar os arquivos

Os menus e formatos disponíveis podem variar por versão do app e tipo de conta. Use o CSV original; não converta nem renomeie um PDF para CSV.

**Extrato da conta:** abra o app Nubank, toque na área do saldo, procure **Exportar extrato**, escolha o mês/período e confirme. Salve o anexo `.csv` disponibilizado pelo aplicativo ou enviado por e-mail. O caminho está descrito no [anúncio oficial do Nubank](https://comunidade.nubank.com.br/novidades/post/exporte-extratos-diretamente-de-sua-conta-nubank-pelo-app-rbRYnw8qndyPd2S); a [documentação Nu Empresas](https://nubank.com.br/empresas/imposto-de-renda) também descreve a disponibilização de CSV em seus fluxos.

**CSV do cartão:** abra **Cartão de crédito**, procure a opção de exportar/compartilhar e salve o CSV disponibilizado pelo app ou enviado por e-mail. Se o menu só oferecer PDF ou não disponibilizar CSV, solicite-o ao atendimento do Nubank. O [guia oficial de faturas](https://blog.nubank.com.br/fatura-do-cartao-de-credito-como-ler-a-sua/) explica o fechamento e envio por e-mail, mas não garante CSV em todas as versões do app.

A Órbita importa o arquivo já obtido, sem conectar à conta e sem pedir credenciais.

### Formatos

- Cartão: `date,title,amount`; data `AAAA-MM-DD`; valor com vírgula decimal. Aceita milhar brasileiro e espaço após sinal negativo, como no exemplo fictício `"- 1.234,56"`.
- Conta: `Data,Valor,Identificador,Descrição`; data `DD/MM/AAAA`; valor com ponto decimal.
- Até 5 MB e 10 mil linhas por arquivo UTF-8, com ou sem BOM. Suporta CRLF/LF, campos entre aspas, aspas escapadas e quebras de linha dentro de campos.
- Valores são convertidos diretamente em centavos inteiros. Descrições de até 1.000 caracteres são preservadas.
- Datas impossíveis, valores malformados/zero, campos ausentes e identificadores inválidos aparecem como erros por linha.

### Importar automaticamente

1. Em **Pontuais**, selecione **Importar CSVs**. Você pode escolher o extrato da conta, o CSV do cartão ou os dois juntos.
2. O cabeçalho identifica cada formato; quando os dois arquivos são escolhidos, a conta é processada primeiro. Os lançamentos válidos são gravados automaticamente.
3. Arquivos ou linhas já importados não são repetidos. Linhas inválidas e possíveis duplicatas ficam de fora e são listadas para conferência; as demais não exigem revisão nem confirmação.
4. Depois da importação, o app abre **Pontuais** no mês com mais lançamentos novos.

Compras e estornos do cartão entram pela data da transação. Um débito **Pagamento de fatura** no extrato continua afetando o saldo da conta, mas fica oculto em **Pontuais** e não entra nos gastos. Registros de pagamento no CSV do cartão são ignorados. As novas importações não cadastram faturas nem incluem valores pendentes do cartão na projeção.

Entradas e saídas da conta, incluindo Pix, são classificadas pelo sinal do valor. O CSV não identifica de forma confiável transferências entre contas próprias; confira os casos desse tipo após a importação.

### Cartão, conta e projeção

- Compra no cartão: gasto na data da compra, sem débito imediato na conta.
- Estorno no cartão: reduz os gastos do cartão; não movimenta o saldo da conta.
- Pagamento de fatura no extrato: reduz o saldo da conta, sem aparecer como outro gasto.
- A projeção das novas importações considera os movimentos da conta, mas não estima vencimento nem saldo pendente de fatura.
- Dados de faturas já cadastrados em importações anteriores são preservados, mas não alteram a projeção.
- Os gráficos excluem pagamentos e transferências. O gráfico mensal desconta estornos dos gastos; a distribuição separa entradas e gastos e informa os estornos à parte.

O saldo inicial é sempre preservado. Caso o extrato comece depois do histórico existente, confira a base de saldo manualmente: o CSV não fornece informação suficiente para inferi-la.

### Duplicatas e preservação dos dados

Na conta, o **Identificador** fica no histórico e bloqueia reimportação em arquivos sobrepostos, inclusive após excluir um lançamento. No cartão, SHA-256 do conteúdo normalizado reconhece arquivos já vistos. Linhas já importadas ficam bloqueadas; linhas antes desmarcadas continuam disponíveis. Em arquivos distintos, coincidências de data/valor são possíveis duplicatas, deixadas de fora por padrão; duas compras legítimas podem ser incluídas individualmente.

Backups agora usam **versão 2**, incluindo faturas, classificações, origem e histórico. Dados IndexedDB e backups versão 1 são validados e migrados em memória, preservando saldo, IDs, categorias, recorrências e exceções. A versão migrada é persistida na próxima gravação bem-sucedida. Nenhum banco é apagado/recriado.

Lançamentos, associações e histórico da importação são gravados em uma única transação `readwrite` do IndexedDB. Falhas e conflitos entre abas abortam tudo. O CSV original não é armazenado; somente os registros selecionados, identificadores e a impressão digital necessários ao histórico.

### Código e testes da importação

- `src/lib/nubank-csv.ts`: parser, prévia, duplicatas e construção da importação.
- `src/lib/finance.ts`: efeitos em conta/gastos, obrigações, validação e migração.
- `src/components/csv-import.tsx`: seleção em lote, validação e importação automática.
- `tests/nubank-csv.test.ts` e `tests/browser/csv.spec.mjs`: formatos, erros, duplicatas, migração, pagamentos parciais, conciliação nas duas ordens e aborto de transação.

Execute `npm test`, `npm run test:e2e`, `npm run lint` e `npm run build`. Todos os testes usam dados fictícios. Arquivos pessoais de referência não são incluídos no repositório, nos testes ou nos logs.
