# Expedição — Janamor

Aplicação de solicitações de separação e expedição construída com Next.js e Supabase.

Supabase hospedado: **Expedição** (`ervwevoiydriroizqkdt`) — Frankfurt, Alemanha (`eu-central-1`).

## Executar localmente

1. Copie `.env.example` para `.env.local` e informe as chaves do Supabase.
2. Execute todas as migrations em `supabase/migrations/`, na ordem numérica, no SQL Editor do Supabase (ou use `supabase db push` em um projeto vinculado).
3. Instale as dependências com `npm install`.
4. Inicie com `npm run dev`.

As rotas principais são `/funcionario`, `/administracao` e `/painel`.

- `/funcionario`: cadastro e acompanhamento das solicitações do usuário.
- `/administracao` (ou `/admin`): visão geral e controle exclusivo para administradores.
- `/administracao/arquivo`: solicitações arquivadas, com opção de restauração.
- `/administracao/equipe`: criação de contas, permissões, senhas e remoção de acessos.
- `/administracao/alertas`: avisos em tempo real para funcionários e para a tela da loja.
- `/painel`: fila pública para a tela da loja, com alertas visuais, sonoros e atualização em tempo real.

O controle de equipe usa `SUPABASE_SERVICE_ROLE_KEY` apenas no servidor. A migration `006_preserve_history_on_user_delete.sql` precisa estar aplicada para remover contas sem apagar o histórico de solicitações e alertas.

## Primeiro administrador

Crie os usuários em **Authentication → Users** no Supabase. O perfil é criado automaticamente. Para promover o primeiro administrador, execute no SQL Editor:

```sql
update public.profiles
set role = 'admin', full_name = 'Seu nome'
where id = '<UUID DO USUÁRIO>';
```

Os demais usuários permanecem com a função `employee`. O painel público `/painel` mostra somente solicitações ativas e não exige login.

## Fluxo da solicitação

1. O funcionário registra o pedido e define exatamente quando ele deve ser entregue.
2. A solicitação entra como `Aguardando confirmação`.
3. A administração confirma o pedido, pode alterar seus dados/status ou excluí-lo.
4. A administração marca o pedido como entregue. A data, a hora e o usuário das ações ficam registrados.
