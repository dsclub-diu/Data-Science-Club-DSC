import { CommitteeView } from "./committee-view";

export const metadata = {
  title: "Committee",
  description: "Meet the executive committee of the Data Science Club, DIU.",
};

// Static, refreshed at most every 5 min; committee edits call revalidatePublic("committee").
export const revalidate = 300;

export default function CommitteePage() {
  return <CommitteeView term={null} />;
}
