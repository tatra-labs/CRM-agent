import { AgentObservationShortcut } from "@/components/demo/agent-observation-shortcut";
import { DemoTabPlaceholder } from "@/components/demo/demo-tab-placeholder";

export default function Agent1Page() {
  return (
    <>
      <AgentObservationShortcut variant="agent1" />
      <DemoTabPlaceholder
        title="Agent 1 (Ask)"
        description="Ask flow, evidence, and trace links will connect in Phase 6."
      />
    </>
  );
}
