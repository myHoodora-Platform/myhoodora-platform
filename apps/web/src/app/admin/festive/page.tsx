import { Suspense } from "react";
import { FestiveHubPage } from "@/features/admin/campaign/festive-hub-page";

export default function Page() {
  return (
    <Suspense>
      <FestiveHubPage />
    </Suspense>
  );
}
