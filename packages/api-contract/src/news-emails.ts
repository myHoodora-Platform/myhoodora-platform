/** News and greetings by email: off until someone says yes (contract §52). `GET`/`PUT /news-emails/me`. */
export interface NewsEmails {
  on: boolean;
  /** They've said yes or no before: don't ask again. */
  answered: boolean;
  /** Their email address is confirmed. */
  canTurnOn: boolean;
}

export const NEWS_EMAILS_LABEL = "News and greetings by email";
export const NEWS_EMAILS_DETAIL = "Festive greetings, new features and what's on. A few a month at most. Unsubscribe any time with one tap.";
