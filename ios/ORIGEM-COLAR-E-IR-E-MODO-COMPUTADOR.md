# Como surgiram o Colar e ir e o Modo computador

Ao consultar um processo no iPhone, duas tarefas simples ficavam trabalhosas. Para abrir um número recebido em uma mensagem, era preciso localizar a pesquisa, tocar no campo, colar e acionar a lupa. Depois de abrir o processo, era comum perder de vista a árvore de documentos e os botões de ação.

## A pista veio de uma janela de computador

Duas capturas do mesmo processo mostravam experiências diferentes. Na janela larga, a árvore ficava à esquerda e o documento à direita, com as ações acima. Na janela estreita, o documento ocupava quase toda a tela. A observação decisiva foi que bastava estreitar a janela do computador para reproduzir a mudança.

No SEI de Rondônia, variamos a largura da página no Chrome e mantivemos a identificação de navegador de computador. Medimos a área útil em pixels CSS, que pode diferir da largura da captura de tela conforme o zoom e a escala do sistema.

| Largura útil | Árvore | Ações do processo |
| --- | --- | --- |
| 1.680, 1.117 e 992 px | Visível | Barra completa |
| 991, 800 e 390 px | Oculta | Barra compacta |

Uma diferença de um pixel bastou para trocar a apresentação. Esse limite foi observado naquela instalação. Outros órgãos podem usar versões, temas e regras diferentes.

## Por que a largura é ajustável

A primeira tentativa usava sempre 1.680 px. Em uma tela de 390 px, encaixar toda essa largura reduzia um botão de 30 px para cerca de 7 px visíveis. Por isso separamos duas decisões. O processo pode usar a largura de computador e os controles de pesquisa precisam continuar confortáveis ao toque.

O **Modo computador** começa em 1.024 px. Depois de dar tempo para o SEI atualizar os quadros, procura sinais da versão compacta, como a barra móvel de ações ou um quadro oculto pelas regras de apresentação. Se esses sinais persistirem, tenta 1.152, 1.280, 1.440, 1.680, 1.920 e 2.048 px, nessa ordem. O ajuste para ao deixar de detectar esses sinais ou ao atingir o limite. A extensão não clica em comandos da árvore para abri-la à força.

Na simulação de uma instalação que escondia apenas a árvore abaixo de 1.200 px, a primeira versão parou cedo demais. O teste levou à verificação dos próprios quadros. Depois da correção, a extensão chegou a 1.280 px e mostrou as duas colunas.

Para uma instalação com regras próprias, há quatro larguras prontas e uma opção **Personalizada** de 992 a 2.560 px. A escolha fica salva localmente por site e pasta. Desligar o modo restaura a configuração original da página. O zoom com dois dedos continua disponível.

## Por que manter a lupa

A segunda ideia partiu do hábito de copiar um número em outro aplicativo. O atalho **Colar e ir** usa o campo de pesquisa rápida que já existe no SEI. Ao tocar no botão, a extensão lê o texto, preserva os zeros à esquerda e aciona a lupa ou o envio normal do formulário. O SEI decide se abre um processo, um documento ou uma lista de resultados.

A lupa e a tecla Enter continuam disponíveis. O atalho não armazena o conteúdo copiado. Se o Safari pedir confirmação, escolha **Colar**. Se o acesso for negado, o campo permanece disponível para colagem manual. Uma leitura vazia, várias linhas ou dois toques rápidos não devem gerar consultas indesejadas.

## Como conferir o resultado

Os testes locais usaram dados fictícios, uma área de transferência simulada e uma página de teste com a estrutura dos quadros do SEI. A verificação da mudança de largura no computador foi feita no site real. A compilação sem assinatura verifica o empacotamento para iOS e simulador. O comportamento no Safari de um iPhone precisa ser verificado no aparelho.

1. Abra uma instalação de teste autorizada, copie um número de teste com zeros à esquerda e toque em **Colar e ir**. Confira se houve uma única pesquisa.
2. Negue a leitura e confira se o campo anterior foi preservado. Teste também a lupa e a tecla Enter.
3. Abra um processo, ative **Modo computador** e selecione **Automática**. Confira a árvore, as ações e o documento com o aparelho em pé e deitado.
4. Experimente uma largura personalizada, amplie a página e navegue para outro processo do mesmo site. Confira se a escolha permanece.
5. Desligue o modo e confira a volta à apresentação original.

Consulte as [instruções de uso e compilação](README.md), o [controle de largura](web/desktop.js), o [atalho de pesquisa](web/paste.js) e os [testes automatizados](tests/).
