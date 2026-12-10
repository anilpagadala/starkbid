import PropTypes from "prop-types";
import { Badge } from "@/components/ui/controls";

export function ProofStatus({ status }) {
  const tone = { Pending: "soon", Approved: "live", Rejected: "danger", Settled: "live" }[status];
  return <Badge tone={tone}>{status}</Badge>;
}
ProofStatus.propTypes = { status: PropTypes.string.isRequired };
