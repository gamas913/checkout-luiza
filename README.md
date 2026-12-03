# Checkout Diário – Luiza (PWA v8)

Diário de produtividade pessoal que funciona no próprio aparelho, offline, instalável como aplicativo.
Quatro áreas que usam os mesmos dados:

- **Novo checkout**: registro do dia (execução).
- **Histórico**: consulta dos dias registrados.
- **Progresso**: análise de desempenho e comportamento ao longo do tempo.
- **Projetos**: planejamento e acompanhamento de cada projeto (novo na v5).

## O que o app faz
- Salva checkouts no próprio aparelho, com rascunho automático enquanto o formulário é preenchido.
- Exporta e restaura backup completo em JSON (agora com os projetos).
- Exporta tudo para Excel (.xlsx).
- Funciona offline depois da primeira abertura e avisa quando há uma versão nova.
- Pode pedir a biometria do celular para abrir (v6).
- Backup e bloqueio ficam no painel **Ajustes**, fora da tela inicial (v7).
- Checkout revisado, olhando também para o que deu certo, com bem-estar e sono (v8).

## Checkout do dia
1. Planejamento × realidade (horas planejadas e realizadas).
2. Projetos trabalhados (horas e o que avançou).
3. O que foi entregue.
4. **Evitei alguma tarefa hoje?** "Não evitei nada" é uma resposta, e é comemorada. Só com "Evitei, sim"
   aparecem a tarefa, se consegui começar e os motivos (agora com "Ansiedade").
5. **Algo me atrapalhou hoje?** Inclui "Nada me atrapalhou :D" (que desmarca as outras opções), "Ansiedade",
   "Questão de saúde" e "Hiperfoco em algo fora do trabalho".
6. **Como eu estive hoje?** Nível de ansiedade (de nada a muito); se houve ansiedade, se consegui me
   autorregular e o que fiz; horas de sono e qualidade do sono.
7. Prioridade absoluta de amanhã.
8. Reflexão do dia, nota, pequena vitória, **algo bom que aconteceu além do trabalho** e melhoria para amanhã.

A pergunta "Existe algum projeto parado?" saiu do checkout, porque a aba Projetos cuida disso. Checkouts antigos
mantêm essa informação (no Histórico, no Excel e na página do projeto), e editar um dia antigo não a apaga.
Tocar nos botões de escolha também salva o rascunho automático.

## Aba Progresso
- Filtros: últimos 7 dias, últimos 30 dias, este mês, mês anterior, todo o período e intervalo personalizado.
- Visão geral: dias registrados, nota média, horas trabalhadas, média por dia, cumprimento do planejado e projetos.
- Evolução: nota do dia, planejado × realizado e produtividade.
- **Bem-estar e sono**: ansiedade média, dias em que consegui me autorregular, sono médio e qualidade do sono;
  gráficos de ansiedade, horas de sono e qualidade do sono; o que mais ajudou a me autorregular.
- Tempo por projeto.
- Comportamento: o que mais atrapalhou, motivos para evitar tarefas e se a tarefa evitada foi iniciada,
  com destaque para os dias em que nada atrapalhou e os dias sem evitar nada.
- **O lado bom**: dias com pequena vitória, com algo bom além do trabalho, sem evitar nada e sem nada
  atrapalhando, e a linha do tempo com vitórias, coisas boas e melhorias.

Dias sem checkout, e perguntas deixadas em branco, ficam fora das médias: nunca contam como zero.

## Ajustes
O botão **Ajustes**, no topo de todas as abas, abre um painel lateral (tela cheia no celular) com:
- **Seus dados**: baixar e restaurar o backup completo, com a data do último backup feito neste aparelho.
- **Bloqueio do app** (veja abaixo).

O painel fecha pelo botão Fechar, pela tecla Esc, tocando fora dele ou com o botão voltar do celular.
Se há checkouts e nenhum backup nos últimos 30 dias, um ponto laranja aparece no botão Ajustes.

## Bloqueio com biometria
Ative em **Ajustes → Bloqueio do app**.
- O app cria uma passkey neste aparelho. Para abrir, o próprio celular confere a digital, o rosto ou o PIN;
  o app nunca recebe a biometria. Vale qualquer digital ou rosto cadastrado no celular.
- Um **código de acesso** (mínimo 6 caracteres) abre o app quando a biometria falha, quando a passkey é apagada
  ou em navegadores sem biometria. Só um hash do código é guardado (PBKDF2-SHA256, 210 mil iterações).
  Depois de 5 erros seguidos, o app passa a esperar antes de aceitar novas tentativas.
- O app bloqueia ao abrir e de novo depois de um tempo fora dele (imediatamente, 1, 5 ou 15 minutos).
  Bloquear não recarrega a página: o que estiver sendo digitado continua lá.
- Dá para bloquear na hora, trocar o código, cadastrar a biometria de novo e desativar.
- A configuração fica em `checkout-lock`, só neste aparelho: não vai para o backup e não é apagada por
  "Apagar todos os dados".
- **Limite:** é uma trava de acesso, não criptografia. Protege de quem pega o celular desbloqueado, mas os dados
  continuam sem criptografia no navegador, e os arquivos de backup continuam legíveis por quem os tiver.
- Guardem o código: sem a biometria e sem o código, não há como abrir o app naquele aparelho
  (os dados só voltariam por um backup).

## Aba Projetos
**Visão geral**
- Indicadores: total de projetos, em andamento, pausados, concluídos e horas registradas nos projetos.
- Um card por projeto: status, prioridade, descrição, próxima ação, progresso das tarefas, prazo,
  horas investidas e último registro no checkout.
- Filtros (todos, não iniciados, em andamento, pausados, concluídos, arquivados), busca pelo nome
  (inclusive nomes anteriores), ordenação (prioridade, atualização, prazo, progresso, horas) e visão em quadro (Kanban).
- Aviso quando há 4 ou mais projetos em andamento ao mesmo tempo (não bloqueia nada).
- **+ Novo projeto**: só o nome é obrigatório; descrição, objetivo, motivo, critério de conclusão,
  início e prazo ficam em "Adicionar detalhes".

**Página do projeto**
- **Próxima ação** em destaque: editar, escolher uma tarefa pendente, remover ou **levar para o checkout**
  (preenche "Prioridade absoluta de amanhã" no formulário aberto, sem salvar — você revisa e salva).
  Quando a tarefa escolhida é concluída, o app pergunta qual é o próximo passo.
- **O que está impedindo o avanço?**: bloqueios com categoria, data e possível solução. Bloqueios abertos
  sobem para o topo da página. Também mostra quantas vezes o checkout apontou o projeto como parado.
- **Tarefas e subtarefas** (dois níveis): concluir, marcar em andamento ou impedida, reabrir, editar,
  excluir (com confirmação), reordenar, prioridade, prazo e estimativa.
- **Marcos**, **Decisões do projeto**, **Anotações** (salvas automaticamente, com títulos, listas,
  checklists e links), **Revisão do projeto** (cinco perguntas, histórico preservado) e
  **Histórico de atividade** (horas e progresso vindos dos checkouts, gráfico por semana e link para o dia no Histórico).
- Arquivar/desarquivar, mesclar outro projeto neste e excluir (só projetos sem registros no checkout).
- Cada projeto tem endereço próprio (`#projeto/ID`); o botão voltar do celular volta para a lista.

**Regras de cálculo**
- Progresso = itens executáveis concluídos ÷ itens executáveis. Tarefa com subtarefas conta pelas subtarefas;
  tarefa sem subtarefas conta ela mesma. Marcos não entram. Sem tarefas: "Nenhuma tarefa cadastrada" (nunca 0%).
- Concluir uma tarefa conclui as subtarefas pendentes dela; reabrir afeta só o item reaberto.
- Horas investidas = soma das horas dos checkouts finalizados ligados ao projeto. O mesmo projeto duas vezes
  no mesmo dia soma as duas linhas. As horas são do projeto, não de cada tarefa: a estimativa das tarefas
  é comparada com as horas do projeto como um todo.
- O status do projeto é independente do progresso das tarefas.

## Modelo de dados
Chaves no `localStorage` (as três primeiras não mudaram):

| Chave | Conteúdo |
|---|---|
| `checkout:AAAA-MM-DD` | checkout finalizado do dia (inalterado) |
| `checkout:draft:AAAA-MM-DD` | rascunho automático (nunca cria projetos) |
| `checkout:projects` | catálogo legado de nomes, mantido por compatibilidade |
| `checkout:project-entities` | array de projetos (v5) |
| `checkout-lock` | configuração do bloqueio deste aparelho (v6); fora dos backups |
| `checkout-backup-last` | data do último backup baixado neste aparelho (v7); fora dos backups |

Cada projeto:
```js
{
  id: "prj_…", name, aliases: [],            // aliases = nomes anteriores
  description, objective, why, definitionOfDone,
  status: "not_started" | "active" | "paused" | "done" | "archived",
  priority: "high" | "medium" | "low" | "",
  startDate, dueDate,                        // "AAAA-MM-DD"
  nextAction, nextActionTaskId,
  tasks: [{ id, title, description, priority, status: "todo"|"doing"|"blocked"|"done",
            dueDate, estimate, createdAt, completedAt, subtasks: [/* mesmo formato, sem subtasks */] }],
  milestones: [{ id, name, description, dueDate, status: "pending"|"done", completedAt }],
  notes:      [{ id, title, content, createdAt, updatedAt }],
  decisions:  [{ id, decision, rationale, date, notes }],
  blockers:   [{ id, description, category, date, solution, status: "open"|"resolved", resolvedAt }],
  reviews:    [{ id, date, advanced, pending, learned, blocking, next }],
  source: "checkout" | "manual", createdAt, updatedAt
}
```
- Todos os itens têm `id` estável (`crypto.randomUUID()` com alternativa segura); índices de array nunca são usados como id.
- Campos desconhecidos são preservados em todas as atualizações.
- Toda alteração é feita numa cópia e só passa a valer depois de gravada. Se o armazenamento estiver cheio,
  nada muda e aparece um aviso.
- Se o conteúdo da chave estiver ilegível, ele é copiado para `checkout:project-entities:recuperado-<data>`
  (nunca é apagado) e os projetos são reconstruídos a partir dos checkouts.

## Ligação entre checkout e projetos
- Nomes são comparados sem diferenciar maiúsculas/minúsculas e espaços extras
  ("Projeto Arquitetônico" = " projeto   arquitetônico "). Acentos contam.
- Ao salvar um checkout, cada nome de projeto é procurado entre os nomes e aliases cadastrados;
  se não existir, o projeto é criado. O texto do checkout fica exatamente como foi digitado.
- Projetos criados na aba Projetos aparecem nas sugestões do campo "Projeto" do checkout
  (arquivados ficam de fora das sugestões).
- **Renomear** guarda o nome antigo em `aliases`: checkouts antigos continuam somando no projeto certo.
- Se um nome corresponder a mais de um projeto (por exemplo, depois de restaurar backups de aparelhos
  diferentes), nada é mesclado sozinho: a aba mostra um aviso com as opções "Ligar a…" e "Mesclar".
  Enquanto isso, as horas com esse nome não entram em nenhum dos dois.
- As abas Progresso e Excel também agrupam pelo projeto cadastrado, então nomes antigos somam no nome atual.

## Migração dos dados antigos
Na abertura do app (e depois de cada checkout salvo ou backup restaurado), o app:
1. lê os checkouts finalizados (rascunhos não) e o catálogo `checkout:projects`;
2. junta nomes equivalentes e usa a grafia mais frequente;
3. cria um projeto só para nomes que ainda não correspondem a nenhum projeto.

Projetos criados assim começam "Em andamento" se têm registros no checkout ("Não iniciado" se o nome só
existia no catálogo), com início na data do primeiro registro. Rodar várias vezes não duplica nada.
Os checkouts originais não são alterados.

## Backup JSON (versão 2)
```js
{ version: 2, exportedAt, entries: [/* checkouts */], projects: [/* catálogo legado */], projectEntities: [/* projetos */] }
```
- Backups da versão 1 continuam sendo aceitos: restauram os checkouts, **somam** os nomes ao catálogo
  e criam projetos para nomes novos, sem mexer nos projetos que já existem.
- Restaurar um backup v2 une os projetos por `id`: vale a versão mais recente de cada projeto, campos
  ausentes são completados pela outra e tarefas, notas, marcos etc. são unidos por `id`. Nada é apagado.

## Planilha Excel
`checkout-luiza-AAAA-MM-DD.xlsx`, sempre com todo o histórico:
1. **Resumo diário** – uma linha por dia (as colunas de bem-estar, sono e "algo bom" ficam no fim).
2. **Projetos** – uma linha por projeto em cada dia; a coluna "Projeto no cadastro" traz o nome atual.
3. **Indicadores** – resumo geral e horas por projeto (fórmulas ligadas às outras abas).
4. **Cadastro de projetos** – status, prioridade, objetivo, critério, prazos, próxima ação, progresso, horas.
5. **Tarefas** – tarefas e subtarefas com status, prazos, estimativas e datas.
6. **Marcos e bloqueios**.

## Estrutura
```
index.html
service-worker.js              cache offline (checkout-luiza-v8)
manifest.webmanifest
assets/css/style.css
assets/js/lock.js              bloqueio com biometria e código de acesso
assets/js/records.js           leitura dos checkouts válidos + compartilhar/baixar arquivos
assets/js/projects.js          ProjectManager: dados dos projetos, migração, cálculos, backup
assets/js/app.js               formulário, histórico, backups, navegação, PWA
assets/js/progress.js          aba Progresso (gráficos em SVG, sem bibliotecas)
assets/js/export-xlsx.js       geração da planilha
assets/js/projects-ui.js       interface da aba Projetos
assets/vendor/xlsx.mini.min.js SheetJS Community Edition 0.18.5 (Apache-2.0), incluído localmente
```

## Atualização do PWA
- O service worker baixa os arquivos novos ignorando o cache HTTP do navegador e apaga os caches das versões anteriores.
- Com o app aberto durante uma atualização (da v5 em diante), aparece "Nova versão do app disponível" com o botão Atualizar.

## Limitações conhecidas
- As horas do checkout são por projeto. Ainda não há como ligar um registro do dia a uma tarefa específica,
  por isso não existe "tempo real por tarefa" (a comparação com estimativas é do projeto inteiro).
- Os dados ficam só neste aparelho/navegador; para levar a outro aparelho use o backup JSON.
- O editor de anotações é de texto simples com marcações leves (#, -, [ ], links), não um editor visual.
