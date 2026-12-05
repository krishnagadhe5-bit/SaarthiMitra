// Removal of seeded demonstration rows, shared by seed-demo (--reset) and clear-demo.
export async function deleteDemoRows(db, { staff = true } = {}) {
  await db.exec(`
    DELETE FROM transactions WHERE is_demo = 1;
    DELETE FROM payouts WHERE is_demo = 1;
    DELETE FROM ai_conversations WHERE is_demo = 1;
    DELETE FROM kb_articles WHERE is_demo = 1;
    DELETE FROM support_tickets WHERE is_demo = 1;
    DELETE FROM notifications WHERE id IN (SELECT notification_id FROM notification_recipients r
      WHERE (r.recipient_type = 'user' AND r.recipient_id IN (SELECT id FROM users WHERE is_demo = 1))
         OR (r.recipient_type = 'mechanic' AND r.recipient_id IN (SELECT id FROM mechanics WHERE is_demo = 1)));
    DELETE FROM reviews WHERE is_demo = 1;
    DELETE FROM request_events WHERE request_id IN (SELECT id FROM requests WHERE is_demo = 1);
    DELETE FROM requests WHERE is_demo = 1;
    DELETE FROM mechanics WHERE is_demo = 1;
    DELETE FROM users WHERE is_demo = 1;`);
  if (staff) await db.exec('DELETE FROM staff WHERE is_demo = 1;');
}
