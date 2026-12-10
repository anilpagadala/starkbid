import { Avatar } from "@/components/common/Avatar";
import { ArrowUpRight, Trophy } from "lucide-react";
import PropTypes from "prop-types";
import { Table } from "@/components/ui/controls";
import { displayMoney } from "./presentation";

export function LeaderboardTable({ bidders, title }) {
  return <Table aria-label={title}>
    <thead><tr>
      <th scope="col">Rank</th><th scope="col">Bidder</th><th scope="col" className="text-right">Auctions won</th>
      <th scope="col" className="text-right">Winning bids</th>
    </tr></thead>
    <tbody>{bidders.map((bidder, index) => <tr key={bidder._id}>
      <td className="font-semibold"><span className="inline-flex items-center gap-2">{index + 1}
        {index === 0 && <Trophy size={15} className="text-amber-700 dark:text-amber-300" aria-hidden="true" />}</span></td>
      <td><div className="flex items-center gap-2 font-semibold">
        <Avatar name={bidder.userName} src={bidder.profileImage?.url} className="size-7 shrink-0 text-xs sm:size-8" />
        <span className="max-w-28 truncate sm:max-w-56">{bidder.userName}</span>
      </div></td>
      <td className="text-right tabular-nums">{bidder.auctionsWon ?? 0}</td>
      <td className="text-right font-semibold tabular-nums">
        <span className="inline-flex items-center gap-1.5">{displayMoney({ major: bidder.moneySpent })}
          <ArrowUpRight size={13} aria-hidden="true" className="hidden text-primary sm:block" /></span>
      </td>
    </tr>)}</tbody>
  </Table>;
}
LeaderboardTable.propTypes = { bidders: PropTypes.arrayOf(PropTypes.object).isRequired, title: PropTypes.string.isRequired };
