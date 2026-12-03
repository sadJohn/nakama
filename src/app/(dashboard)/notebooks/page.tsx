import { CreateNotebookForm } from "@/components/notebooks/create-notebook-form";
import { NotebookList } from "@/components/notebooks/notebook-list";

export default function NotebooksPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">我的笔记本</h1>
      <CreateNotebookForm />
      <NotebookList />
    </div>
  );
}
