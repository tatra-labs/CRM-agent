import { Agent2SessionDemo } from "@/components/demo/agent-2-session-demo";
import { DemoTabPlaceholder } from "@/components/demo/demo-tab-placeholder";

export default function Agent2Page() {
  return (
    <>
      <Agent2SessionDemo />
      <DemoTabPlaceholder
        title="Agent 2 (Chat)"
        description="Chat, session history, and referent drawer will connect in Phase 7."
      />
    </>
  );
}
