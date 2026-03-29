import { DemoCompaniesProvider } from "@/components/demo/demo-companies-provider";
import { DemoSettingsProvider } from "@/components/demo/demo-settings-provider";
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
        <DemoSettingsProvider>
          <DemoShell>{children}</DemoShell>
        </DemoSettingsProvider>
      </DemoCompaniesProvider>
    </ToastProvider>
  );
}
