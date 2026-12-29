# Despesas

Aplicativo de despesas compartilhadas para um titular local, com uso pessoal offline e demonstração descartável. A interface usa português brasileiro, centavos inteiros em BRL e o fuso inicial `America/Sao_Paulo`.

[English](README.md) · [Evidências de verificação](docs/verification.md) · [Inventário inicial](docs/inventory.md)

A pasta inicial não continha fontes, `Despesas_Design_Electron.zip` nem `despesas-ui/`. Esta implementação segue a paleta e os fluxos do pedido. A comparação com as seis telas aprovadas permanece pendente até o pacote estar disponível. A entrega é local; não houve publicação nem conexão com contas reais.

## Executar a partir das fontes

Use Node.js 24 LTS e npm 12. O ambiente de desenvolvimento é Windows x64 com Node 24.22.2. A instalação inicial de dependências precisa de rede; o aplicativo compilado e a demonstração funcionam offline. No PowerShell, use `npm.cmd` se a política de execução bloquear `npm.ps1`, sem alterar a política do computador.

```powershell
npm.cmd ci
npm.cmd run verify
npm.cmd run dev
```

No Linux, os mesmos comandos usam `npm` em vez de `npm.cmd`. O Electron precisa de sessão gráfica e das bibliotecas de sistema exigidas pelo Chromium na distribuição. O build e os percursos empacotados foram verificados no Ubuntu 26.04.1 sob WSL2/WSLg, com Node 26.13.0 e npm 12.2.2 no host Linux. As instruções abaixo registram os limites de bibliotecas/FUSE desse ambiente.

| Comando | Finalidade |
| --- | --- |
| `npm run dev` | Compilar os recursos e abrir o desktop, sem servidor localhost |
| `npm run build` | Gerar o HTML autônomo e os bundles do processo principal e preload |
| `npm run typecheck` | Verificar tipos da interface, contratos, domínio, infraestrutura, testes e Electron |
| `npm test` | Executar testes unitários e de integração com dados fictícios |
| `npm run test:watch` | Acompanhar alterações durante o desenvolvimento |
| `npm run test:e2e` | Executar os percursos de navegador/desktop definidos no script |
| `npm run test:packaged` | Verificar um binário empacotado com perfis sintéticos; no Linux, informe o caminho após `--` |
| `npm run test:bank-config` | Verificar quatro IDs separados por vírgula e sua precedência sobre preferências antigas, sem credenciais bancárias |
| `npm run test:config` | Verificar modo inicial pelo arquivo, prioridade de `.env`/legado e isolamento dos perfis; passe um executável empacotado após `--` para verificá-lo |
| `npm run test:accounts` | Verificar a seleção de contas descobertas e as mensagens de importação com uma interface pessoal fictícia offline |
| `npm run test:sources` | Verificar a confirmação do período, a separação conta/cartão, os vínculos de faturas e os rateios desiguais |
| `npm run test:ui` | Exercitar revisão bancária, edição, diálogos, extratos, temas e janela estreita |
| `npm run test:installer` | Verificar o instalador Windows com instalação temporária protegida, abertura de perfil fictício e desinstalação |
| `npm run package:dir` | Gerar a aplicação desktop descompactada |
| `npm run package:win` | Gerar o instalador NSIS assistido Windows x64 em `release/Despesas-Setup-1.0.0-Windows-x64.exe` |
| `npm run package:linux` | Gerar AppImage Linux x64; verificado no Ubuntu/WSLg |
| `npm run audit:artifacts` | Inspecionar a entrega para arquivos privados excluídos |
| `npm run verify` | Verificar tipos, executar testes e compilar |

O inicializador de desenvolvimento remove a variável herdada `ELECTRON_RUN_AS_NODE` antes de abrir o Electron. Alguns ambientes a utilizam para executar Node dentro do Electron; mantê-la ativada impediria a abertura normal do desktop.

O `package-lock.json` fixa as dependências resolvidas. Versões principais: Electron 38.4.0, Vue 3.5.22, TypeScript 5.9.3, Vite 7.1.12, Tailwind 4.1.16, SQL.js 1.13.0 e electron-builder 26.0.12. O Node incorporado ao Electron é separado do Node usado no terminal; o teste do executável empacotado registra a compatibilidade efetivamente observada.

O projeto inclui as políticas de instalação exigidas pelo npm 12. O `.npmrc` define `allow-git=all` porque a ferramenta de rebuild do electron-builder resolve a dependência Git oficial `electron/node-gyp` no commit exato fixado pelo lockfile. O `package.json` autoriza explicitamente os scripts de instalação das versões fixadas de Electron, esbuild e electron-winstaller. Preserve esses arquivos junto ao lockfile para reproduzir a instalação. As configurações valem apenas para este projeto; não é preciso mudar políticas globais do npm ou de execução do PowerShell.

O SQL.js executa SQLite real compilado para JavaScript, usando `sql-asm.js` (`SELECT sqlite_version()` retornou 3.49.1), sem módulo nativo dependente da ABI do Node. O desktop e a demonstração compartilham o motor, as migrações e as consultas. A escolha favorece uma distribuição offline simples; bases muito grandes exigem avaliar desempenho.

O empacotamento Windows usa `signAndEditExecutable: false` e aplica ícone/metadados em um hook local `afterPack`, com o `rcedit` fornecido pela versão fixada de electron-winstaller. Isso contorna a indisponibilidade de criação de links simbólicos durante a extração da ferramenta padrão. O aplicativo gerado não possui assinatura digital; nenhum certificado ou segredo de assinatura foi incluído. A pasta `assets/` contém o ícone local editável e seus formatos gerados para desktop.

Para gerar o instalador Windows, execute:

```powershell
npm.cmd run package:win
```

Abra `release/Despesas-Setup-1.0.0-Windows-x64.exe` e siga o assistente de instalação em português brasileiro. O escopo padrão é o usuário atual, normalmente em `%LOCALAPPDATA%/Programs/Despesas`, com escolha da pasta de instalação. A instalação cria atalhos na Área de Trabalho e no menu Iniciar e registra a opção de desinstalação no Windows. Para remover o aplicativo instalado, use **Configurações > Aplicativos > Aplicativos instalados > Despesas > Desinstalar** ou o desinstalador gerado. A desinstalação padrão preserva o perfil pessoal em `%APPDATA%/Despesas`, incluindo o banco e o `.env`/`config.env` legado privados; siga a orientação de cópia abaixo ao atualizar ou reinstalar.

O instalador contém os recursos do aplicativo e o runtime Electron. O `.env` do projeto é uma configuração de desenvolvimento com credenciais privadas e fica fora do Setup. A configuração pessoal deve ficar no perfil persistente do usuário, preferencialmente em `%APPDATA%/Despesas/.env` no Windows; um `%APPDATA%/Despesas/config.env` existente continua aceito. O aplicativo instalado não procura o projeto nem usa a pasta de trabalho do atalho para encontrar a configuração. A ordem completa está abaixo. O primeiro setup NSIS passou por instalação/desinstalação real em pasta temporária e pelos sete grupos de execução com perfis fictícios; [verification.md](docs/verification.md) distingue esse registro anterior da correção posterior de configuração.

O artefato Linux é `release/Despesas-1.0.0-Linux-x86_64.AppImage`. Os percursos empacotados passaram com a sandbox do Chromium ativada no WSLg, usando o modo de extração do AppImage:

```sh
chmod +x release/Despesas-1.0.0-Linux-x86_64.AppImage
APPIMAGE_EXTRACT_AND_RUN=1 ./release/Despesas-1.0.0-Linux-x86_64.AppImage
# Verificação automatizada a partir das fontes:
APPIMAGE_EXTRACT_AND_RUN=1 npm run test:packaged -- release/Despesas-1.0.0-Linux-x86_64.AppImage
```

A montagem direta por FUSE não estava disponível porque faltava `libfuse.so.2`; o modo de extração evita essa dependência do inicializador e mantém a sandbox. Essa imagem mínima Ubuntu também não continha bibliotecas NSPR, NSS e ALSA. Na verificação, `apt download` baixou `libnspr4`, `libnss3` e `libasound2t64`, `dpkg-deb -x` extraiu os pacotes na pasta temporária de build, e `LD_LIBRARY_PATH` apontou para `usr/lib/x86_64-linux-gnu` extraído. Não houve instalação global nem alteração de segurança/sistema. Uma instalação Linux comum precisa dessas bibliotecas; as versões verificadas e o limite de FUSE estão em `test-results/linux-verification.json`.

## Selecionar o ambiente

O processo principal escolhe um único arquivo de configuração antes de interpretar `APP_ENV`. Nessa etapa, extrai somente `APP_ENV`; credenciais bancárias são interpretadas e fornecidas ao cliente bancário apenas em `personal`. Um `APP_ENV` desconhecido interrompe a abertura com diagnóstico antes de acessar a base pessoal. Sem `APP_ENV` no arquivo escolhido ou no ambiente do processo, o padrão continua `demo`. A URL, a interface e o IPC não podem mudar para `personal`.

PowerShell:

```powershell
$env:APP_ENV = 'personal'
npm.cmd run dev
```

Linux:

```sh
APP_ENV=personal npm run dev
```

No desenvolvimento, copie `.env.example` para um `.env` privado na pasta de trabalho e configure `APP_ENV=personal`. No Windows instalado, feche as janelas, coloque a configuração pessoal em `%APPDATA%/Despesas/.env`, incluindo `APP_ENV=personal`, e reabra pelo atalho instalado. Se já usa `config.env` nesse perfil, pode mantê-lo enquanto não houver um `.env` de prioridade maior.

Em uma execução real, `DESPESAS_CONFIG_FILE` com valor não vazio prevalece sobre a busca automática, tanto no desenvolvimento quanto após a instalação. Ele deve conter um caminho absoluto para um arquivo existente. Um caminho explícito inválido interrompe a abertura; um valor vazio usa a busca normal. Fora desse caso, o aplicativo instalado escolhe o primeiro arquivo existente nesta ordem:

1. `<userData>/.env` — normalmente `%APPDATA%/Despesas/.env` no Windows.
2. `<userData>/config.env` — localização legada compatível.
3. `.env` na pasta que contém o `Despesas.exe` instalado.

Somente esse arquivo é usado, sem combinar o conteúdo dos demais candidatos. Variáveis do ambiente do processo prevalecem sobre o arquivo escolhido, inclusive `APP_ENV`. No desenvolvimento sem caminho explícito, usa-se o `.env` da pasta de trabalho. O aplicativo instalado nunca busca uma pasta de trabalho arbitrária nem descobre automaticamente o projeto. Sem arquivo de configuração e sem `APP_ENV` no processo, abre a demonstração.

Prefira o `.env` do perfil como localização persistente. A alternativa ao lado do executável fica dentro da pasta de instalação e pode ser removida na desinstalação; arquivos privados nunca devem ser versionados nem incorporados ao Setup. Reinicie o processo principal depois de alterar o arquivo ou o ambiente do processo.

| Comportamento | `personal` | `demo` |
| --- | --- | --- |
| Primeiro uso | Perfil e pessoa “Você” na mesma transação | Exemplos fictícios reproduzíveis |
| Relógio | Dia atual no fuso salvo | Data de demonstração controlada |
| Base | `<userData>/personal/finance.sqlite` | SQLite em memória por janela/documento ou aba |
| Recarregar/fechar | Preserva os registros confirmados | Descarta alterações e repõe os exemplos |
| Bancos | Consulta opcional de leitura, solicitada pelo titular | Adaptador fictício separado, sem cliente ou credenciais bancárias |

O HTML é sempre demonstração. Abra `dist/Despesas.html` diretamente no navegador, inclusive sem rede. Código, SQLite, fontes e ícones estão incorporados. Cada aba usa sua própria memória, sem localStorage, IndexedDB ou transporte para o perfil pessoal. Distribua `THIRD_PARTY_NOTICES.md` junto ao HTML.

Os processos Electron de demonstração usam o diretório separado `<userData>/demo-runtime` para o bloqueio de instância única e uma partição Chromium não persistente. Abrir a demo não pode exibir ou se comunicar com uma instância pessoal pelo bloqueio de processo; o armazenamento da sessão Chromium também fica separado. A base financeira continua exclusiva de cada janela/documento; a partição Chromium não identifica a sessão financeira.

Em **Preferências > Aparência e região**, o tema **Escuro** usa preto e cinzas neutros, com botões pretos e texto claro. A janela usa uma barra própria no estilo do aplicativo, com área para arrastar e controles de minimizar, maximizar/restaurar e fechar. A barra acompanha o tema e permanece utilizável com formulários abertos; não há menu horizontal **Despesas / Exibir**. **Acompanhar o sistema** usa o tema do sistema operacional. O tema escolhido é restaurado ao reabrir o perfil pessoal. Os atalhos continuam disponíveis: `Ctrl+R` recarrega, `Ctrl+Shift+R` força a recarga, `Ctrl++`, `Ctrl+-` e `Ctrl+0` ajustam o zoom e `F11` alterna a tela cheia. Na demonstração, `Ctrl+Shift+N` abre outra janela.

## Dados pessoais, cópia e recuperação

O Electron determina a raiz com `app.getPath('userData')`, normalmente `%APPDATA%/Despesas` no Windows e `$XDG_CONFIG_HOME/Despesas` ou `~/.config/Despesas` no Linux. A base fica em `personal/finance.sqlite` abaixo dessa raiz. Configurações do sistema podem alterar o caminho base; use o caminho real da instalação.

O banco SQLite não é criptografado. Ele contém descrições, apelidos, frases originais interpretadas, auditoria e movimentos importados. A proteção de credenciais do sistema, quando solicitada, protege apenas o segredo lembrado, não o extrato nem a base financeira.

Um único processo principal é dono do perfil. As gravações usam transações SQLite curtas, integridade referencial por conexão e substituição atômica do arquivo a partir de uma cópia temporária. O SQL.js não mantém WAL ativo em disco nesta implementação. Não abra outro gravador nem substitua o arquivo enquanto o aplicativo estiver aberto.

Para fazer uma cópia consistente, feche todas as janelas e aguarde o encerramento do processo; copie `personal/finance.sqlite` para um local privado. Antes de reinstalar, atualizar ou migrar de computador, preserve essa cópia e a configuração privada separadamente. Para recuperar, feche o app, guarde o arquivo atual como alternativa, copie a base salva para o mesmo caminho e reabra. As migrações são ordenadas e preservam o histórico; uma base de versão futura não suportada é rejeitada. Os testes de migração usam bases sintéticas. Não distribua bancos pessoais, cópias temporárias, exportações ou logs.

O schema atual é a versão 4: a versão 1 cria perfil, registros financeiros e auditoria; a versão 2 inclui bancos e configurações locais de importação; a versão 3 preserva o `source_type` original; a versão 4 acrescenta subtipos de conta, vínculos locais de responsabilidade/conta de pagamento, faturas e a conta de origem das despesas. Despesas importadas existentes recebem sua conta pelo vínculo já estabelecido com o movimento. Valores, datas, parcelas gravadas, acertos, auditoria e vínculos anteriores são preservados. A migração não inventa pessoa, conta de pagamento ou fatura para um registro antigo. Faça a cópia consistente descrita acima antes de atualizar.

## Despesas, pessoas e acertos

Cadastre outra pessoa ou um grupo para liberar o lançamento. A pessoa automática “Você” sozinha não libera a entrada. Um grupo vazio libera a entrada, mas antes de gravar exige escolher pagador e pelo menos um responsável elegível.

Comece por uma frase ou escolha **Preencher manualmente**. O parser local gera um rascunho editável com evidências e estados por campo. Uma frase completa recebe revisão compacta; a incompleta preserva os dados reconhecidos e destaca o primeiro campo obrigatório. Categoria e observação são opcionais. **Registrar despesa** grava uma despesa, suas parcelas finais, eventual vínculo bancário e auditoria em uma transação.

O rateio igual distribui centavos restantes na ordem estável dos IDs: R$100 em três parcelas resulta em R$33,34, R$33,33 e R$33,33. Valores individuais precisam somar o total exato. Rascunhos importados abrem em **Valores individuais**: em uma compra de R$120, Ana pode responder por R$80 e Bruno por R$40. Um único responsável recebe automaticamente o total, e **Dividir igualmente** continua disponível. O pagador pode adiantar o gasto sem assumir uma parcela.

Pendências atravessam meses e são compensadas somente no mesmo par e contexto de grupo ou direto. Saldo líquido zero pode coexistir com valor a pagar a uma pessoa e a receber de outra. Os acertos registram pagamentos feitos fora do aplicativo, não ultrapassam a pendência atual do par/contexto e não aumentam os gastos. Editar ou cancelar uma despesa preserva os acertos e pode gerar valor a devolver. Corrija acertos cancelando o original e registrando outro. Arquivar pessoas/grupos mantém o histórico; encerrar participação limita apenas novos gastos no grupo.

## Regras do parser local

O parser determinístico não usa IA hospedada nem rede. Reconhece números comuns por extenso, valores BRL, termos informais, nomes completos e apelidos locais, declarações explícitas de pagador, o titular, datas relativas e datas completas. A falta de data gera sugestão visível a partir do relógio injetado. Datas sem ano aparecem para revisão; datas incompletas ou conflitantes exigem escolha.

Os nomes são resolvidos apenas entre pessoas elegíveis do perfil/contexto atual. Papéis ambíguos, nomes iguais, erros de digitação, troco/desconto incerto, decimais malformados e responsáveis ausentes exigem perguntas de negócio. Preço unitário não é somado novamente ao total explícito. Múltiplos gastos ou pagadores exigem um lançamento por vez. Hipóteses ficam fora das despesas confirmadas. Frases de devolução/acerto e Pix sem finalidade precisam ser classificados. A confirmação preserva texto original e versão do parser. O reconhecimento é conservador e não cobre linguagem natural irrestrita; revise os campos antes de confirmar.

## Configurar Meu Pluggy

A integração é opcional. Lançamentos, acertos e histórico importado permanecem disponíveis offline. O app só lê conexões próprias já autorizadas pelo titular; não inicia pagamentos nem transferências.

1. Conecte cada banco próprio no [Meu Pluggy](https://meu.pluggy.ai). No [Dashboard da Pluggy](https://dashboard.pluggy.ai), com a mesma conta, vincule o conector **MeuPluggy** à aplicação pela tela Demo. Cada banco tem sua autorização. O serviço pessoal admite até cinco conexões conforme seus termos. Consulte o [guia oficial](https://docs.pluggy.ai/pt/docs/guides/meu-pluggy-personal-use).
2. Copie `clientId`, `clientSecret` e os `itemId` autorizados. A listagem geral `GET /v2/items` não está disponível para esse modo. Configure somente identificadores próprios.
3. Forneça credenciais apenas ao processo principal, por ambiente local ou configuração privada:

```dotenv
APP_ENV=personal
PLUGGY_CLIENT_ID=YOUR_CLIENT_ID
PLUGGY_CLIENT_SECRET=YOUR_CLIENT_SECRET
PLUGGY_ITEM_IDS=YOUR_FIRST_ITEM_ID,YOUR_SECOND_ITEM_ID
PLUGGY_ACCOUNT_IDS=
PLUGGY_REMEMBER_SECRET=false
```

4. Use **Importar extrato**, escolha **Data inicial** e **Data final** e confirme **Importar período**. Nenhuma consulta bancária começa antes dessa confirmação; cancelar não consulta a origem. Sem contas salvas ou selecionadas, isso descobre contas sem importar movimentações. Abra **Preferências > Meu Pluggy**, marque as contas pelo nome, salve a seleção e importe o período desejado novamente. Deixe `PLUGGY_ACCOUNT_IDS` vazio ou ausente para preservar essa escolha após reiniciar. Para nova descoberta, limpe a seleção nas preferências, salve e importe. Digite IDs externos (`externalId`) somente quando precisar da configuração manual avançada. Se uma conta não for encontrada, revise a lista descoberta e remova IDs de exemplo/desatualizados de `PLUGGY_ACCOUNT_IDS`; o app informa a divergência em vez de descartar uma escolha silenciosamente. Ao trocar um item após reconectar, os movimentos e despesas confirmadas são preservados; revise os vínculos antes de converter novos registros.
5. O processo principal obtém uma API Key temporária em `POST /auth`, reutiliza-a em memória e a renova quando necessário. Envia `X-API-KEY` somente a `https://api.pluggy.ai`, consulta `/accounts?itemId=...` e `/v2/transactions?accountId=...&dateFrom=...&dateTo=...` e segue a query completa de `next` no mesmo endpoint. Os dois dias escolhidos são inclusivos. Connect Token pertence ao widget e não se confunde com o segredo da aplicação nem com a API Key de leitura. Referências: [autenticação](https://docs.pluggy.ai/pt/reference/authentication) e [paginação por cursor](https://docs.pluggy.ai/pt/reference/transaction/transactions-list-by-cursor).

`PLUGGY_ITEM_IDS` aceita até cinco IDs distintos separados por vírgula; espaços, entradas vazias e repetições são removidos. As contas de cada item configurado são consultadas. `PLUGGY_ACCOUNT_IDS` é opcional, aceita o mesmo formato e seleciona quais contas terão suas movimentações importadas. Um valor vazio ou ausente usa a seleção salva de contas; quando não existe seleção, o aplicativo descobre as contas. Não preencha com um identificador de exemplo. Prefira selecionar pelo nome as contas encontradas na interface. Reinicie o processo principal do aplicativo depois de alterar o arquivo.

Na inicialização, listas não vazias do arquivo ou das variáveis de ambiente prevalecem sobre as preferências salvas, evitando que uma seleção antiga esconda novos IDs. Para `PLUGGY_ITEM_IDS`, a variável ausente recupera os itens salvos e o valor explicitamente vazio limpa a seleção de itens. Para `PLUGGY_ACCOUNT_IDS`, que é opcional, tanto vazio quanto ausente preservam a escolha salva de contas. Limpe as contas pela interface quando quiser nova descoberta. Alterações nas preferências valem imediatamente; na próxima abertura, um valor não vazio do arquivo ou do ambiente volta a prevalecer. Omita as variáveis para administrar as seleções persistentes somente pela interface; a variável opcional de contas também pode permanecer vazia. A busca do arquivo segue **Selecionar o ambiente**, acima, e o ambiente do processo prevalece sobre o único arquivo escolhido.

Não há widget integrado. **Importar extrato** consulta o que a Pluggy já disponibilizou; os itens pessoais normalmente seguem a atualização aproximadamente diária do Meu Pluggy. A conclusão local e a atualização informada pela origem são horários separados. Cada página é reexecutável com upsert por identidade; a marca de conclusão avança somente depois da importação selecionada terminar. Repetir uma importação interrompida não apaga edições manuais nem duplica o mesmo movimento de origem.

Falha de rede, limite de consultas, credenciais rejeitadas/expiradas, chave temporária vencida e conexão/autorização indisponível têm diagnósticos próprios. A validade do consentimento é verificada no item, inclusive quando listas vazias acompanham o estado `UPDATED`. Renove no Dashboard e confira os IDs resultantes; um novo item não é presumido igual ao antigo.

`PLUGGY_REMEMBER_SECRET=true` solicita proteção do sistema operacional via `safeStorage` do Electron. Só é usada quando disponível e, no Linux, se o backend não for `basic_text`. Caso contrário, o segredo permanece apenas na sessão do processo, sem alternativa em texto simples. `clientId` e `clientSecret` não passam pela API da interface. Não inclua configuração privada nem arquivos de segredos protegidos em pacotes ou capturas.

Um movimento importado é apenas uma origem até o titular escolher **Usar como despesa**, conferir pagador, contexto, responsáveis e rateio e confirmar pelo mesmo serviço de gravação. Também é possível vincular uma despesa existente ou ignorar o movimento. Créditos e estornos não viram despesas pelo valor absoluto. Sinal, moeda, tipo de conta, natureza e dia do calendário da origem são preservados. Compras parecidas com IDs externos diferentes permanecem separadas para revisão. Alterações relevantes em movimentos vinculados são sinalizadas, sem reescrever despesas confirmadas.

## Contas, pessoas, cartões e faturas

**Extrato bancário** separa movimentos de contas bancárias das compras de cartões de crédito pelo tipo/subtipo informado pela origem. Resumos e filtros permitem consultar cada conta, pessoa ou fatura. Despesas confirmadas mantêm a conta de origem e têm filtros independentes por conta/tipo; o contexto de grupo ou direto continua determinando as pendências. Movimentos em moeda estrangeira mantêm a moeda original, e os totais são separados por moeda. O aplicativo não soma BRL e USD nem converte uma compra estrangeira silenciosamente em despesa BRL.

Em **Preferências > Meu Pluggy > Pessoas, contas e cartões**, use **Organizar conta** para vincular uma pessoa local ativa como responsável sugerida. Essa escolha é uma sugestão no novo rascunho: não muda quem pagou nem reescreve parcelas confirmadas. O titular continua como sugestão inicial de pagador de uma compra importada, editável antes da confirmação. Cada compra pode ser atribuída a outras pessoas com valores individuais diferentes; salvar a organização da conta não confirma despesas nem cria pessoas.

Para um cartão, **Organizar conta** também define a conta bancária padrão de pagamento. Em uma fatura da origem, **Vincular conta** permite substituir esse padrão somente para aquela fatura. Os vínculos locais organizam a conta prevista para pagamento; não iniciam um pagamento nem comprovam que a fatura foi paga. A compra permanece ligada ao cartão de origem; o vínculo da fatura não transfere a compra para a conta corrente.

Os cabeçalhos de faturas vêm de `/bills?accountId=...`, separadamente dos movimentos. `creditCardMetadata.billId`, quando informado pelo provedor, vincula uma compra à fatura do respectivo cartão; as identidades locais são delimitadas pela conta do cartão. Esses metadados dependem do conector, incluindo suporte de Open Finance. A ausência é mostrada como **Sem fatura informada**, sem criar uma fatura fictícia a partir do mês do calendário. Uma fatura pode vencer depois do período das compras; cabeçalhos relevantes com vencimento futuro continuam disponíveis para essas compras. O endpoint de faturas não aceita os filtros de data das transações: os cabeçalhos são lidos separadamente e relacionados localmente.

Produto de faturas indisponível ou sem permissão, informado como HTTP 403 ou 404, gera aviso explícito e permite importar as transações selecionadas. Outras falhas de autorização, rede ou servidor mantêm seu diagnóstico e as páginas concluídas. Um cabeçalho de fatura não vira outra despesa, e um movimento de pagamento de fatura não oferece conversão direta como despesa compartilhada: confirmar as compras não pode contar o total novamente. A fatura usa o total e a moeda da origem, sem reconstruí-los a partir de compras importadas parcialmente. Referências: [faturas](https://docs.pluggy.ai/pt/reference/bill/bills-list) e [metadados de transações](https://docs.pluggy.ai/pt/docs/products/transactions).

Toda importação pergunta o período, inclusive uma descoberta de contas. Mudar o intervalo não exclui importações anteriores, despesas confirmadas ou revisões/vínculos locais. Linhas fora do intervalo confirmado não são importadas; a conclusão e o último intervalo concluído só avançam após todas as páginas necessárias. O intervalo escolhido permanece visível na revisão e após uma falha; o seletor de mês permite voltar à consulta de um único mês. As fixtures iniciais da demo usam internamente um intervalo sintético explícito e não abrem esse diálogo na inicialização.

O tipo original de débito/crédito fica preservado em `sourceType`. Metadados ou descrições claras de estorno, pagamento de fatura e transferência entre contas próprias geram as classificações conservadoras `REFUND`, `INVOICE` e `TRANSFER`, que bloqueiam conversão/vínculo direto como despesa. Se o movimento representar uma compra compartilhada já paga, revise-o separadamente e use o lançamento manual com a natureza correta. Compras Pix em estabelecimentos não são classificadas como transferência apenas por conter “Pix”. O tipo `DEBIT` sozinho não comprova uma compra: o titular precisa revisar cada movimento. Descrições incertas e metadados ausentes não são resolvidos com segurança por esse classificador local limitado.

## Arquitetura e limites da entrega

`src/domain` reúne cálculos, parser e calendário puros. `src/shared` define DTOs tipados e validação das fronteiras. `src/application` coordena regras e transações. `src/infrastructure` contém migrações e repositórios SQLite. `src/bank` separa o adaptador fictício do cliente pessoal. `electron` controla arquivos, ciclo de vida, preload isolado e IPC restrito. O renderer recolhe formulários e mostra DTOs, sem SQL, caminhos, canais arbitrários ou segredos.

O renderer Electron usa isolamento de contexto e sandbox, sem integração Node. O processo principal valida o documento principal de origem e cada comando. A identidade da sessão demonstrativa é derivada da janela/documento; o HTML não pode solicitar um perfil pessoal.

A entrega Windows x64 usa o instalador assistido `release/Despesas-Setup-1.0.0-Windows-x64.exe`; `release/win-unpacked/Despesas.exe` é a aplicação empacotada que ele instala. A entrega Linux inclui `release/Despesas-1.0.0-Linux-x86_64.AppImage`, verificado no WSLg em modo de extração. A demonstração offline é `dist/Despesas.html`, também distribuída com as licenças em `release/Despesas-1.0.0-Offline-demo.zip`. A correção atual de configuração aprovou tipos/build e 206 testes unitários/de integração no Windows e no Ubuntu/WSLg. Oito grupos de inicialização passaram nas fontes Windows, no aplicativo Windows empacotado atualizado e no AppImage Linux real; o Windows empacotado também passou por sete grupos de execução. As verificações automáticas usam perfis fictícios. A correção privada local autorizada está registrada separadamente. Os testes anteriores da interface/aplicativo e os sete grupos do primeiro instalador NSIS, com sete grupos de execução instalada, continuam no histórico; não se repetiu a instalação sobre o aplicativo já instalado do titular nesta correção. Os artefatos não têm assinatura digital.

Consulte [verification.md](docs/verification.md) para comandos, relatórios e limites precisos. Os testes bancários substituem somente o transporte por respostas fictícias; não houve sincronização com contas reais. A comparação visual com a referência original e a importação real feita pelo titular permanecem etapas separadas. Os artefatos ficam locais; publicar, contratar serviços e conectar contas reais dependem de outro pedido.

O suporte a cartões inclui classificação de origem, cabeçalhos de faturas do provedor e vínculos locais de responsabilidade/conta de pagamento, todos de leitura. Gestão de limite, agenda de parcelamentos, conciliação automática de pagamentos e iniciação de pagamentos ficam fora deste escopo. Vínculos de pessoas e contas são escolhidos explicitamente; nenhuma pessoa é deduzida pelo número do cartão, estabelecimento ou nome do banco. A implementação e a verificação desta funcionalidade não acessaram configuração privada, registros pessoais ou API bancária real; o diagnóstico anterior somente de leitura está documentado separadamente.

O teste de ponta a ponta pode definir `DESPESAS_TEST_USER_DATA` no Electron empacotado ou de desenvolvimento, somente para um subdiretório de perfil abaixo de uma pasta temporária `despesas-e2e-*` ou `despesas-packaged-*` do sistema. Outros caminhos são rejeitados. A busca fica restrita ao `.env` desse perfil fictício, seguido do `config.env` legado; ignora `DESPESAS_CONFIG_FILE`, a pasta de trabalho e os arquivos ao lado do executável. O script também remove variáveis `PLUGGY_*` herdadas antes de iniciar o processo. Esse recurso serve apenas à verificação com dados fictícios e não permite apontar o aplicativo para uma base pessoal arbitrária.

## Diagnóstico da consulta de movimentações

O endpoint por cursor `/v2/transactions` recebe `accountId`, `dateFrom` e `dateTo` para o intervalo inicial confirmado e a query completa de `next` nas seguintes. Ele não aceita `page` nem `pageSize`; o tamanho da página é administrado pela Pluggy. Os endpoints separados `/accounts` e `/bills` mantêm sua paginação documentada por page/pageSize. Falhas HTTP exibem a etapa, o status HTTP e somente códigos permitidos do provedor, sem mensagens brutas, identificadores ou corpos de resposta. Referências: [transações](https://docs.pluggy.ai/pt/docs/products/transactions), [códigos de erro](https://docs.pluggy.ai/pt/reference/error-codes).
