import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { AppShell, Heading, SideNav, SideNavHeading, SideNavItem, SideNavSection, Text } from '../index.js';

// Spec 0005 AC-5 for the shell parts the dashboard moves onto in slice 7: landmarks, the current
// page marked, a skip link, and every item a real link reachable by Tab.

function Shell() {
  return (
    <div style={{ height: 360 }}>
      <AppShell
        height="fill"
        sideNav={
          <SideNav header={<SideNavHeading heading="Ada Stores" />}>
            <SideNavSection title="Back office">
              <SideNavItem label="Status" href="#status" />
              <SideNavItem label="Modules" href="#modules" isSelected />
              <SideNavItem label="Branding & region" href="#branding" />
            </SideNavSection>
          </SideNav>
        }
        contentPadding={4}
      >
        <Heading level={1}>Modules</Heading>
        <Text>Turn the parts of Stackpos your business uses on or off.</Text>
      </AppShell>
    </div>
  );
}

const meta = { component: Shell } satisfies Meta<typeof Shell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Light: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole('main')).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Modules' })).toHaveAttribute('aria-current', 'page');
    // A skip link comes first, then the navigation in order.
    await userEvent.tab();
    await expect(canvas.getByRole('link', { name: 'Skip to content' })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole('link', { name: 'Status' })).toHaveFocus();
  },
};

export const Dark: Story = { globals: { mode: 'dark' } };

export const Contrast: Story = { globals: { mode: 'contrast' } };
