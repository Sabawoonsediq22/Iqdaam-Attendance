import { redirect } from "next/navigation";

// The Teachers list is now the Teachers section of the Staff page.
// The teacher *profile* stays at /teachers/[id] — other pages link to it.
export default function TeachersPage() {
  redirect("/staff?tab=teachers");
}
