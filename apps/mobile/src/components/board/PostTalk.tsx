import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { canBeReported, type BoardPost, type ChatView } from '@fb/shared-types';
import { api, errText } from '../../services/api';
import { useAuth } from '../../store/auth';
import { useSettings } from '../../store/settings';
import { Button } from '../Button';
import { kit, useBoard, when } from './kit';

/** What a reader can say about a post: still there or finished, write to the seller, "this is wrong". Same as the website's. */
export function PostTalk({ p }: { p: BoardPost }): React.JSX.Element {
  const { L, w } = useBoard();
  const { user } = useAuth();
  const chatOn = useSettings().supportChatOn;
  const go = useNavigation().navigate as unknown as (screen: string, params?: object) => void;
  const [votes, setVotes] = useState(p.votes);
  const [ask, setAsk] = useState(false);
  const [told, setTold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const act = async (fn: () => Promise<void>): Promise<void> => {
    if (!user) return go('Phone');
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const vote = (stillThere: boolean): void => void act(async () => setVotes((await api.post<BoardPost>(`/board/posts/${p.id}/vote`, { stillThere })).votes));
  const chat = (): void => void act(async () => go('Chat', { id: (await api.post<ChatView>(`/chats/land/${p.id}`, {})).id }));
  const report = (): void =>
    void act(async () => {
      await api.post(`/board/posts/${p.id}/report`, {});
      setAsk(false);
      setTold(true);
    });
  const said = votes ? [votes.yes ? w.saidThere(votes.yes) : '', votes.no ? w.saidGone(votes.no) : '', votes.lastAt ? w.lastSaid(when(votes.lastAt, L)) : ''].filter(Boolean).join(' · ') : '';
  if (p.mine) return <Button label={w.mine} variant="secondary" size="sm" fullWidth={false} onPress={() => go('MyPosts')} />;
  return (
    <View style={{ gap: 8 }}>
      {said ? <Text style={kit.good}>{said}</Text> : null}
      <View style={kit.wrapRow}>
        {votes ? <Button label={w.there} size="sm" fullWidth={false} disabled={busy} variant={votes.mine === true ? 'primary' : 'secondary'} onPress={() => vote(true)} /> : null}
        {votes ? <Button label={w.gone} size="sm" fullWidth={false} disabled={busy} variant={votes.mine === false ? 'primary' : 'secondary'} onPress={() => vote(false)} /> : null}
        {p.kind === 'LAND' && chatOn ? <Button label={w.chat} disabled={busy} onPress={chat} /> : null}
        {canBeReported(p.kind) && !told && !ask ? <Button label={w.wrong} variant="ghost" size="sm" fullWidth={false} disabled={busy} onPress={() => setAsk(true)} /> : null}
      </View>
      {ask ? (
        <View style={kit.wrapRow}>
          <Text style={kit.body}>{w.wrongAsk}</Text>
          <Button label={w.wrong} variant="danger" size="sm" fullWidth={false} loading={busy} onPress={report} />
          <Button label={L === 'hi' ? 'नहीं' : 'No'} variant="ghost" size="sm" fullWidth={false} onPress={() => setAsk(false)} />
        </View>
      ) : null}
      {told ? <Text style={kit.good}>{w.wrongDone}</Text> : null}
      {err ? <Text style={kit.bad}>{err}</Text> : null}
    </View>
  );
}
