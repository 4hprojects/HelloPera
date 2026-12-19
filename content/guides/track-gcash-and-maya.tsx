import { H2, LI, Note, P, UL } from '@/lib/content/prose';
import type { Article } from '@/lib/content/types';

export const meta = {
  slug: 'track-gcash-and-maya',
  title: 'How to track GCash and Maya spending without double-counting',
  excerpt:
    'Cash-ins, send-money, QR payments and bank transfers each mean something different. Record each one right and your e-wallet balance matches the app.',
  author: 'The HelloPera team',
  publishedAt: '2026-12-20',
  status: 'published' as const,
  category: 'Getting started',
  readingMinutes: 5,
  seoDescription:
    'A practical way to record GCash and Maya cash-ins, payments, send-money and transfers so your spending totals and e-wallet balance stay accurate.',
};

export function Body() {
  return (
    <>
      <P>
        An e-wallet is an account like any other: money goes in, money goes out, and the
        balance should match what the app on your phone shows. Most mistakes come from
        recording the wrong kind of movement, not from missing ones. This guide covers the
        movements people make every week. HelloPera does not connect to GCash or Maya. You
        record what happened, which keeps you in control of what counts.
      </P>

      <H2>Set the wallet up once</H2>
      <P>
        Add the wallet as its own account and enter today&rsquo;s balance as the opening
        balance. Copy the figure from the wallet app, to the centavo. Everything after
        that starts from a number you know is right.
      </P>

      <H2>Cash-in from your bank: a transfer</H2>
      <P>
        Moving ₱2,000 from your bank to your wallet is a transfer between your own
        accounts. Nothing was spent. If you record it as an expense, the ₱2,000 is counted
        once at the cash-in and again when you actually spend it.
      </P>

      <H2>Cash-in at a store: a transfer from cash</H2>
      <P>
        Handing ₱1,000 of bills to a cashier to load your wallet moves money from your
        cash wallet to your e-wallet. It is a transfer, from your cash account to your
        GCash or Maya account.
      </P>

      <H2>Paying with QR or online: an expense</H2>
      <P>
        Paying a merchant is an expense from the e-wallet, with the category of whatever
        you bought. That is the only moment spending happens.
      </P>

      <H2>Send money to a person: it depends</H2>
      <UL>
        <LI>
          <strong>Paying for something</strong>, such as your share of dinner: an expense.
        </LI>
        <LI>
          <strong>Lending it</strong>: not an expense. Record it as money owed to you,
          under Receivables. You still own that money; someone just has it for now.
        </LI>
        <LI>
          <strong>Sending to your own other wallet or bank</strong>: a transfer.
        </LI>
      </UL>

      <H2>Fees</H2>
      <P>
        A transfer or cash-out fee is a small expense of its own. Record it as a separate
        expense from the e-wallet. The balance only matches once the fee is in.
      </P>
      <Note>
        Once a month, compare your HelloPera balance with the wallet app. If they differ,
        use Reconcile on the account: it shows the difference and, only if you ask and say
        why, records one adjustment you can see later.
      </Note>
    </>
  );
}

const article: Article = { ...meta, Body };
export default article;
