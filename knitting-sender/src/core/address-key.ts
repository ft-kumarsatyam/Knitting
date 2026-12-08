// The JS copy of the database function sender.address_key (migrations/002_g2_review.sql), used
// where the database is not involved: matching CRM contact methods to the recipient (review
// finding M3). test/integration/address-variants.test.ts checks both give the same key.
//
// lower(trim(address)); the local part (everything before the last '@') loses everything from
// the first '+'; for gmail.com and googlemail.com it also loses dots and the domain becomes gmail.com.
export const addressKey = (address: string): string => {
  const a = address.trim().toLowerCase();
  const at = a.lastIndexOf('@');

  if (at < 0) return a;

  let local = a.slice(0, at).split('+')[0]!;
  let domain = a.slice(at + 1);

  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    domain = 'gmail.com';
    local = local.replaceAll('.', '');
  }

  return `${local}@${domain}`;
};

export const isGmailKey = (key: string): boolean => key.endsWith('@gmail.com');
