import React from 'react';
import { Alert } from 'antd';
import { errorText } from '../../lib/documents';
import { Button } from './Button';

export interface LoadErrorProps {
  /** The results of the useQuery calls this screen depends on */
  queries: { isError: boolean; error: unknown; isFetching: boolean; refetch: () => unknown }[];
  /** Said when the server gave no reason of its own */
  message: string;
  className?: string;
}

/** Says that something did not load and offers to try again. Shows nothing while all is well. */
export const LoadError: React.FC<LoadErrorProps> = ({ queries, message, className }) => {
  const failed = queries.filter((q) => q.isError);
  if (failed.length === 0) return null;
  return (
    <Alert
      type="error"
      showIcon
      className={className}
      message={errorText(failed[0].error, message)}
      action={
        <Button size="compact" loading={failed.some((q) => q.isFetching)} onClick={() => failed.forEach((q) => q.refetch())}>
          Try Again
        </Button>
      }
    />
  );
};
