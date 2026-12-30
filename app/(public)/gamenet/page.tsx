import GamenetExperience from '@/components/gamenet/GamenetExperience'
import { getGamenetContentSafe } from '@/lib/gamenet/content'
import React from 'react'
import "./gamenet.css";

// Content comes from the database (managed in the admin dashboard); render on every request so
// the admin's changes show up immediately and the build never needs a database.
export const dynamic = 'force-dynamic'

export default async function GamenetPage() {
  const content = await getGamenetContentSafe()
  return <GamenetExperience content={content} />
}
