import { BoardList, boardListMeta, type BoardListProps } from '@/components/board/BoardList';

export const generateMetadata = () => boardListMeta('LAND');

export default function Page(p: BoardListProps): React.ReactNode {
  return <BoardList kind="LAND" {...p} />;
}
