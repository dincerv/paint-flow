import type { Stage } from '../scenes/stage/Stage';
import type { Analytics } from '../utils/analytics';
import type { Feedback } from '../utils/feedback';
import type { Progress } from './progress';

/** App-wide services, set up once by BootScene before any other scene runs. */
export const app = {
  progress: undefined as unknown as Progress,
  feedback: undefined as unknown as Feedback,
  analytics: undefined as unknown as Analytics,
  /** The 3D world behind the UI canvas. */
  stage: undefined as unknown as Stage,
};
