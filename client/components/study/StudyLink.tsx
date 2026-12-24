import Link from "next/link";
import { linkButton } from "./styles";

/** Marks a record that belongs to Study, and leads to where it is edited. */
export function StudyLink({ title }: { title: string }) {
  return (
    <Link href="/study?tab=goals" className={`${linkButton} shrink-0`} onClick={(e) => e.stopPropagation()}>
      Study<span className="sr-only">: open {title}</span>
    </Link>
  );
}
