import { redirect } from "next/navigation";

// The Users list is now the Accounts section of the Staff page.
// Kept as a route so existing links and bookmarks still land somewhere sane.
export default function UsersPage() {
  redirect("/staff?tab=accounts");
}
