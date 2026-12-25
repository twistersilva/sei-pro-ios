# SEI Pro iOS para Safari

Versão de desenvolvimento derivada do [SEI Pro Lab 3.9.8](https://github.com/SEI-Pro/sei-pro/tree/331c16c02e2b1654438ab06fc017f2cd8a99f9b4). Consulte a [licença](../LICENSE.txt) e os [créditos](../CREDITOS.md). O código em `ios/` transforma uma cópia de `dist/` durante a compilação.

## Compilar

Use Node 22 ou superior na raiz de uma cópia limpa. Execute `node --test ios/tests/*.test.mjs` e `node ios/prepare.mjs`. A pasta `ios/build/extension` deve estar ausente antes da geração. Para repetir, renomeie a saída anterior. Em um Mac com Xcode 27.1, execute `bash ios/build.sh`. O fluxo manual `safari-ios` do Codemagic executa as mesmas etapas e guarda o projeto Xcode, o manifesto, os registros e os aplicativos de depuração sem assinatura. O ZIP de depuração para dispositivo exige assinatura antes da instalação.

## TestFlight interno

O fluxo manual `safari-testflight` usa a branch `ios/safari`. No Codemagic, confira a revisão antes de iniciar esse fluxo. Mantenha chaves e certificados exclusivamente na integração do Codemagic. São necessários dois perfis App Store compatíveis com o certificado de distribuição da equipe, para `com.twistersilva.SEI-Pro-iOS` e `com.twistersilva.SEI-Pro-iOS.Extension`.

O script gera um arquivo Release na versão 1.0, usa o número do projeto Codemagic nos dois componentes e confere as assinaturas e os recursos do IPA antes do envio. O envio é exclusivo para testes internos, sem solicitação de análise externa. Acompanhe o processamento e a distribuição no TestFlight do App Store Connect. Instale o aplicativo pelo TestFlight com a conta do testador interno. O IPA App Store não é um instalador avulso.

## Painel Maré e Sessão

O painel Maré oferece um botão e um gesto lateral para mudar o Modo computador. O controle de ondas pausa o movimento. A preferência de redução de movimento do sistema tem prioridade. Os três atalhos abrem a importação, as ferramentas de PDF e as configurações.

No SEI de Rondônia e no da Prefeitura de Porto Velho, use **Sessão** para configurar um lembrete local de salvamento. **Renovar durante o uso** começa desligado em cada site e só solicita renovação quando existe um aviso reconhecido com ação explícita, foco e atividade recente. O servidor define o prazo e pode encerrar a sessão. Nenhum documento é salvo automaticamente pelo lembrete.

No login SIP reconhecido, **Entrar com senha salva** permite uma tentativa em até 30 segundos após o toque, se o Safari indicar que preencheu os dois campos. O módulo Sessão verifica a indicação de preenchimento sem ler a senha. A opção legada de autopreenchimento do SEI Pro, quando ligada, lê e sincroniza o valor entre os campos de senha da própria página. Confirme o Face ID e o segundo fator quando solicitados. Se o campo de senha estiver oculto, use o login oficial ou confira a opção **Autopreencher senha no login** do SEI Pro.

## Usar a pesquisa e o modo computador

No SEI, copie um número ou termo e toque em **Colar e ir** ao lado da lupa. Em telas estreitas, procure o ícone de prancheta com seta. O Safari pode pedir confirmação para colar. A extensão só lê o texto nesse toque e não guarda a pesquisa. O formulário original do SEI recebe a consulta. Se a leitura falhar, cole no campo e use a lupa. O atalho exige o formulário de pesquisa rápida reconhecido na página principal.

No menu do SEI Pro iOS, ative **Modo computador**. A opção **Automática** começa em 1.024 px e experimenta larguras maiores, até 2.048 px, se detectar a barra compacta ou um quadro oculto pelo layout. A identificação depende da estrutura de cada instalação. Para ajustar, escolha uma largura da lista ou **Personalizada**, informe de 992 a 2.560 px e toque em **Aplicar**. Use dois dedos para ampliar. Desligar o modo restaura a configuração da página. A extensão armazena a escolha localmente por site e pasta do SEI.

Veja [como surgiram o Colar e ir e o Modo computador](ORIGEM-COLAR-E-IR-E-MODO-COMPUTADOR.md) e o que conferir no aparelho.

## Importar no iPhone

Quando o aplicativo estiver instalado, habilite a extensão nas configurações do Safari e permita o acesso ao site do SEI. No menu do SEI Pro, abra **Importar funções**, escolha [manifest.json de exemplo](examples/manifest.json) no app Arquivos e confira a prévia. Para testar um ZIP, compacte esse manifesto sozinho. Use um único manifesto na raiz ou em uma pasta, até 256 KiB, ZIP até 32 MiB.

O exemplo inclui uma dependência ausente e um script externo de propósito. A prévia deve aceitar dois comandos, adaptar um e deixar os demais itens pendentes. Confirme para aplicar. **Desfazer última importação** restaura a lista anterior. Nenhum documento já editado é revertido. O editor continua usando o botão Salvar do SEI.

Use `manifest_version` 2 ou 3, `name`, `version` e a lista `sei_pro_ios.commands`. Cada comando tem um identificador estável `id`, um título `label`, um tipo `type` e, se necessário, uma lista de identificadores `requires`. Reutilizar o identificador atualiza o comando. Há espaço para até 100 comandos ativos. Para evitar gravações simultâneas em abas abertas, o Safari precisa oferecer Web Locks para aplicar ou desfazer a importação.

| Tipo | Efeito ao tocar |
| --- | --- |
| `copyText` | Copia o campo `text` |
| `insertText` | Insere `text` como texto simples na seleção do editor |
| `copyProcess` | Copia o número de processo identificado na página |
| `insertReference` | Insere o número do documento identificado no editor |

Só use modelos sem dados pessoais ou sigilosos. Os comandos e a última cópia para desfazer ficam no armazenamento local da extensão, compartilhados entre os sites do SEI autorizados. O importador não instala JavaScript, não solicita os acessos do manifesto e não importa backups da conta. Scripts de terceiros exigem adaptação no código e nova compilação.

## Validação pendente no Safari

- Conferir a ativação das regras originais em cada instalação. A cobertura de endereços de origem inclui padrões .br, .org e .rio. O alcance depende das permissões do Safari, do endereço e da estrutura do SEI. Verificar subpastas, login em domínio separado e acessos revogados.
- Importar uma vez e alternar entre dois ambientes de teste do SEI. Confirmar que o botão só usa os dados da página atual. Negar o acesso em um terceiro domínio e confirmar que o botão não aparece. Não usar processos reais em testes de escrita.
- Verificar o foco, a seleção, a gravação manual e a reabertura do conteúdo com os editores reais. Conferir painéis em nova aba, operações em lote, PDF, OCR, agente, anexos e retorno após suspensão da aba.
- O Safari pode suspender conexões. Reabra o painel a partir do SEI após uma suspensão. A ponte verifica a origem do site e o identificador da aba. As rotinas do agente só funcionam por acionamento manual nesta versão, para evitar execuções duplicadas entre abas. Sincronização contínua de arquivos depende dos seletores persistentes oferecidos pelo navegador. Notificações, downloads e detecção de inatividade do navegador de desktop não são declarados como permissões opcionais nesta versão.
- Compilar e conferir os arquivos do pacote não certifica o funcionamento dos itens dos [manuais](../pages) no aparelho.
