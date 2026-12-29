import { BoardDetail, boardDetailMeta, type BoardDetailProps } from '@/components/board/BoardDetail';

export const generateMetadata = (p: BoardDetailProps) => boardDetailMeta('SCHEME', p);

export default function Page(p: BoardDetailProps): React.ReactNode {
  return <BoardDetail kind="SCHEME" {...p} />;
}
