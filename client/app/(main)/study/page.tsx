import { Suspense } from "react";
import { Loading } from "@/components/ui/States";
import { StudyRoom } from "@/components/study/StudyRoom";

export default function StudyPage() {
  return (
    <Suspense fallback={<Loading label="Loading Study" />}>
      <StudyRoom />
    </Suspense>
  );
}
