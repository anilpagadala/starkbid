export const publicLinks = [
  ["/", "Home"], ["/auctions", "Explore"], ["/leaderboard", "Leaderboard"], ["/how-it-works-info", "How It Works"], ["/about", "About"],
];

export function roleLinks(user) {
  if (!user) return [];
  if (user.role === "Super Admin") return [["/dashboard", "Admin overview"], ["/dashboard/auctions", "Auction management"],
    ["/dashboard/proofs", "Commission proofs"], ["/dashboard/analytics", "Analytics"], ["/me", "Profile"]];
  if (user.role === "Auctioneer") return [["/seller", "Seller overview"], ["/me", "Profile"], ["/view-my-auctions", "My Auctions"],
    ["/create-auction", "Create Auction"], ["/submit-commission", "Commission"]];
  return [["/buyer", "Bidder overview"], ["/my-bids", "My bids"], ["/me", "Profile"]];
}
