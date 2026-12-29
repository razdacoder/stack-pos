import type { BranchDetails, BranchUpdate } from '@stackpos/core';
import { Banner, Button, Divider, EmptyState, VStack } from '@stackpos/ui';
import { Fragment } from 'react';
import { PageHeader } from '../shared/PageHeader';
import { BranchForm } from './BranchForm';
import type { BranchSave } from './branches-api';

export interface BranchesActions {
  save: (form: BranchUpdate & { id: string }) => Promise<BranchSave>;
  refresh: () => Promise<void>;
}

/** `/settings/branches`: what receipts say about each branch (spec 0010, AC-17). */
export function BranchesPage({
  branches,
  businessName,
  actions,
}: {
  branches: readonly BranchDetails[] | null;
  businessName: string;
  actions: BranchesActions;
}) {
  return (
    <VStack gap={6} padding={6} className="w-full max-w-5xl">
      <PageHeader title="Branches" about="The name, address, phone and footer on each branch’s receipts." />
      {branches === null && (
        <Banner
          status="error"
          title="The branches could not be loaded"
          description="The server did not answer. Tills keep printing what they have."
          endContent={<Button label="Try again" clickAction={() => actions.refresh()} />}
        />
      )}
      {branches?.length === 0 && (
        <EmptyState title="No branches" headingLevel={2} description="Every branch of this business is archived." />
      )}
      {branches?.map((branch, index) => (
        <Fragment key={branch.id}>
          {index > 0 && <Divider />}
          <BranchForm branch={branch} businessName={businessName} onSave={actions.save} onSaved={actions.refresh} />
        </Fragment>
      ))}
    </VStack>
  );
}
