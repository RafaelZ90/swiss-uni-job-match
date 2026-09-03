import dynamic from "next/dynamic";

const ZurichDashboard = dynamic(() => import("./ZurichDashboardClient"), {
  ssr: false,
  loading: () => (
    <div className="page-stack zurich-dashboard">
      <div className="skeleton-stack" aria-busy="true" aria-label="Loading dashboard">
        <div className="skeleton skeleton-cards" />
        <div className="skeleton skeleton-panel" />
        <div className="skeleton skeleton-table" />
      </div>
    </div>
  ),
});

export default function Page() {
  return <ZurichDashboard />;
}
