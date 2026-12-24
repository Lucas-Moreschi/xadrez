import { PositionTrainer } from '../components/PositionTrainer';
import { useI18n } from '../i18n';
import { ENDGAMES } from '../train/endgames';

const LEVEL = new Map(ENDGAMES.map((item) => [item.id, item.level]));
const GROUPS = [{ items: ENDGAMES }];

/** Finais contra o motor: posições teóricas para ganhar ou segurar, até virarem automáticas. */
export default function EndgamesPage() {
  const { t } = useI18n();
  return (
    <PositionTrainer
      title={t('endgames.title')}
      help={t('endgames.help')}
      path="/treinar/finais"
      store="endgame"
      activity="endgames"
      groups={GROUPS}
      note={(item) => `${t(`endgames.goal.${item.goal as 'mate' | 'draw' | 'promote'}`)}, ${t('endgames.level', { n: LEVEL.get(item.id) ?? 0 })}`}
    />
  );
}
