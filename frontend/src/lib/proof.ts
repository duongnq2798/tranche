// Facts shown over the photo on the home page. Each one happened on preprod
// and links to the project page that shows it from the chain (see README,
// "What is live on preprod", and docs/TESTING_REPORT.md).

export type Fact = { title: string; body: string; href: string; linkLabel: string };

export const PROOF: { committee: Fact; refund: Fact } = {
  committee: {
    title: "Approved by 2 of 3 reviewers",
    body: "27.5 ADA moved from the escrow into a payout stream.",
    href: "/p/5e6f0844f0417df83081ba3f43fed5a85516194d6d212e6595df0002",
    linkLabel: "See the project",
  },
  refund: {
    title: "A project stopped. Backers were paid back.",
    body: "18 and 42 ADA, in proportion to their pledges. Nobody had to sign.",
    href: "/p/d87e65447d3d67096572130609c0a2b8dcdb6755c4eb53abd10d0001",
    linkLabel: "See the project",
  },
};
