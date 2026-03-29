import { DemoCompaniesProvider } from "@/components/demo/demo-companies-provider";
import { DemoScopeProvider } from "@/components/demo/demo-scope-provider";
import { DemoShell } from "@/components/demo/demo-shell";
import { ToastProvider } from "@/components/demo/toast-provider";

export default function DemoLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ToastProvider>
      <DemoCompaniesProvider>
        <DemoScopeProvider>
          <DemoShell>{children}</DemoShell>
        </DemoScopeProvider>
      </DemoCompaniesProvider>
    </ToastProvider>
  );
}
