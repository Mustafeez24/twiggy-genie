import { query } from '../db.js';
import { CommerceError } from '../commerce-error.js';

// The time window is based on the last message, never on when the chat was opened.
// Return only display fields. Never send model context, session IDs or approval data.
export async function archives(owner: string) {
  const { rows } = await query(
    `
    SELECT conversation_id AS id,
      left((array_agg(content->>'text' ORDER BY id) FILTER (WHERE role='user'))[1],80) AS title,
      count(*)::int AS count, max(created_at) AS updated,
      max(created_at) + interval '24 hours' AS expires
    FROM conversation_history
    WHERE user_id=$1 AND conversation_id <> 'genie' AND role IN ('user','assistant')
    GROUP BY conversation_id
    HAVING max(created_at)>now()-interval '24 hours' AND bool_or(role='user')
    ORDER BY max(created_at) DESC, max(id) DESC`,
    [owner],
  );
  return rows;
}

export async function transcript(owner: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new CommerceError('not_found', 'Chat unavailable.', 404);
  const { rows } = await query(
    `
    SELECT role,content->>'text' AS text FROM conversation_history
    WHERE user_id=$1 AND conversation_id=$2 AND role IN ('user','assistant')
    AND EXISTS (SELECT 1 FROM conversation_history WHERE user_id=$1 AND conversation_id=$2
      AND role IN ('user','assistant') AND created_at > now()-interval '24 hours')
    ORDER BY id`,
    [owner, id],
  );
  if (!rows.length) throw new CommerceError('not_found', 'Chat unavailable.', 404);
  return { messages: rows };
}
