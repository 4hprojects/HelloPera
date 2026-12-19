import { H2, LI, Note, P, UL } from '@/lib/content/prose';
import type { Article } from '@/lib/content/types';

export const meta = {
  slug: 'track-utang',
  title: 'Utang: how to track money you borrow and money you lend',
  excerpt:
    'Borrowing is not income and lending is not spending. Here is how to keep both visible without bending your monthly totals.',
  author: 'The HelloPera team',
  publishedAt: '2026-12-20',
  status: 'published' as const,
  category: 'Planning',
  readingMinutes: 5,
  seoDescription:
    'How to record informal loans with family and friends — utang you owe and money owed to you — so your income, spending and net worth stay accurate.',
};

export function Body() {
  return (
    <>
      <P>
        Informal loans between family and friends are part of everyday money in the
        Philippines. They are also the easiest way to make a tracker lie: borrowed money
        looks like income, and lent money looks like spending. Neither is true.
      </P>

      <H2>When you borrow</H2>
      <P>
        Add an account for the debt, a liability, such as &ldquo;Utang to Tita
        Lorna&rdquo;. In HelloPera the <em>Utang to someone</em> template sets this up.
        When the ₱5,000 arrives in your wallet, record a transfer from the utang account
        to the wallet. Your cash goes up, your debt goes up by the same amount, and your
        net worth does not change. That is correct: you are not richer, you are holding
        someone else&rsquo;s money.
      </P>
      <P>
        Each repayment is a transfer the other way, from your wallet to the utang account.
        When the debt reaches zero, you are square.
      </P>

      <H2>When you lend</H2>
      <P>
        Record it under Receivables: who has it, how much and, if there is one, when they
        said they would pay. The money left your wallet, but it is still yours, so it is
        not spending. Mark payments against it as they come back, partial ones included.
      </P>

      <H2>What not to do</H2>
      <UL>
        <LI>
          Do not record borrowed money as income. Your income for the month would include
          money you have to give back.
        </LI>
        <LI>
          Do not record lent money as an expense. Your spending would include money you
          expect to see again.
        </LI>
        <LI>
          Do not count interest you agreed informally as part of the loan. If you pay
          extra on top, that extra is an expense when you pay it.
        </LI>
      </UL>
      <Note>
        If a loan will clearly never be repaid, that is a decision for you to make. Close
        the receivable and record the amount as an expense, with a note, on the day you
        decide. Your history then shows what happened and when.
      </Note>
    </>
  );
}

const article: Article = { ...meta, Body };
export default article;
