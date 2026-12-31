import { Application } from './entities/application.entity';
import { Interview } from 'src/interview/entities/interview.entity';
import type { ReachedStatus } from './reached-status';

/** Raw Prisma row before flattening _count / interviews. */
export interface ApplicationDbRow extends Omit<
  Application,
  'interviews' | 'interviewCount'
> {
  _count: { interviews: number };
  interviews?: Array<{ interview: Interview }>;
  /** For reachedStatus. Absent in older test rows. */
  statusChanges?: Array<{
    fromStatus: Application['status'] | null;
    toStatus: Application['status'];
  }>;
}

/** Raw Prisma join row before flattening. */
export interface UserApplicationDbRow {
  userId: string;
  applicationId: string;
  application: ApplicationDbRow;
}

/** Flattened application with computed interviewCount and reachedStatus. */
export interface ApplicationResult extends Application {
  interviewCount: number;
  reachedStatus: ReachedStatus;
}

/** findAll envelope — preserves userId/applicationId alongside the flattened application. */
export interface UserApplicationResult {
  userId: string;
  applicationId: string;
  application: ApplicationResult;
}
