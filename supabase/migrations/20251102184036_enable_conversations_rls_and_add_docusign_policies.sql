/*
  Enable RLS on conversations.

  The original migration also added policies to docusign_documents, but no
  migration in this repository creates that table. Keeping those statements
  makes a clean database replay fail. DocuSign policies belong with the future
  migration that introduces the table.
*/

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
