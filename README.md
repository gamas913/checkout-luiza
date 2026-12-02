# Checkout Diário – Luiza (PWA v4)

## O que esta versão faz
- Salva checkouts no próprio aparelho.
- Mantém uma lista de nomes de projetos já usados.
- Salva rascunho automaticamente enquanto o formulário é preenchido.
- Exporta e restaura backup completo em JSON.
- Funciona offline após a primeira abertura.
- Pode ser instalada como aplicativo no celular ou computador.
- **Novo:** aba **Progresso**, com indicadores, gráficos de evolução e análise de comportamento.
- **Novo:** botão **Exportar para Excel (.xlsx)**, nas abas Histórico e Progresso.

## Visual
- Fundo branco com blocos cinza-claro, inspirado no iOS, e um degradê de fim de tarde no topo.
- Fontes do próprio sistema (San Francisco no iPhone/Mac, Roboto no Android): nada é baixado da internet.
- No celular as abas ficam numa barra fixa embaixo; em telas largas viram um controle segmentado.
- Campos com 17px de fonte, para o iPhone não dar zoom ao tocar.

## Aba Progresso
- Filtros: últimos 7 dias, últimos 30 dias, este mês, mês anterior, todo o período e intervalo personalizado.
- Indicadores: dias registrados, nota média, horas trabalhadas, média de horas por dia,
  cumprimento das horas planejadas e projetos trabalhados.
- Gráficos: nota do dia, planejado × realizado, produtividade (realizado ÷ planejado) e tempo por projeto.
  Cada gráfico tem uma tabela com os mesmos dados ("Ver dados em tabela").
- Comportamento: distrações, motivos para evitar tarefas, quantas vezes a tarefa evitada foi iniciada,
  projetos parados, reflexão do dia, pequenas vitórias e melhorias.

Regras dos cálculos:
- Só entram checkouts salvos. Rascunhos automáticos e o catálogo de projetos ficam de fora.
- Dias sem checkout são "sem registro", nunca zero. Campos em branco (por exemplo, nota não marcada)
  ficam fora da média correspondente.
- Cumprimento = horas realizadas ÷ horas planejadas, somando apenas os dias que têm as duas informações.
- Projetos com o mesmo nome escrito com maiúsculas/minúsculas diferentes são somados juntos.
- Em períodos longos (ou telas estreitas) os gráficos agrupam por semana ou mês, e avisam isso.

## Planilha Excel
Arquivo `checkout-luiza-AAAA-MM-DD.xlsx` com todo o histórico, em três abas:
1. **Resumo diário** – uma linha por dia, com todos os campos do checkout.
2. **Projetos** – uma linha por projeto em cada dia (data, projeto, horas, progresso).
3. **Indicadores** – resumo geral e horas por projeto, com fórmulas ligadas às outras abas.

No celular o arquivo abre a folha de compartilhamento (Arquivos, Drive…) quando o aparelho permite;
caso contrário, é baixado — o mesmo mecanismo do backup JSON.

## Estrutura
```
index.html
service-worker.js            cache offline (versão checkout-luiza-v4)
manifest.webmanifest
assets/css/style.css
assets/js/records.js         leitura dos checkouts válidos + compartilhar/baixar arquivos
assets/js/app.js             formulário, histórico, backups, PWA
assets/js/progress.js        aba Progresso (gráficos em SVG, sem bibliotecas)
assets/js/export-xlsx.js     geração da planilha
assets/vendor/xlsx.mini.min.js   SheetJS Community Edition 0.18.5 (Apache-2.0), incluído localmente
```

O formato dos dados no `localStorage` não mudou (`checkout:AAAA-MM-DD`, `checkout:draft:…`, `checkout:projects`).
