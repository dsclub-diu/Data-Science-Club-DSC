import { CommitteeView } from "../../committee-view";

export const metadata = {
  title: "Committee",
  description: "Meet the executive committee of the Data Science Club, DIU.",
};

// /committee?term=X is rewritten here by middleware. Rendered on first visit, then cached (ISR).
export const revalidate = 300;
export const dynamicParams = true;
export async function generateStaticParams() {
  return [];
}

export default async function CommitteeTermPage({ params }: { params: Promise<{ label: string }> }) {
  const { label } = await params;
  return <CommitteeView term={decodeURIComponent(label)} />;
}
