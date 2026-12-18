import { notFound } from "next/navigation";
import Trial from "./Trial";

export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Trial />;
}
