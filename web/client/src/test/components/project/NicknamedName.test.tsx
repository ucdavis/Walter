import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { Nicknamed } from '@/components/project/NicknamedName.tsx';

afterEach(cleanup);

it('shows the nickname with the official name beneath', () => {
  render(<Nicknamed name="Official Project Name" nickname="Smith startup" />);
  expect(screen.getByText('Smith startup')).toBeInTheDocument();
  expect(screen.getByText('Official Project Name')).toBeInTheDocument();
});

it('renders only the official name when there is no nickname', () => {
  const { container } = render(
    <Nicknamed name="Official Project Name" nickname={null} />
  );
  expect(container).toHaveTextContent(/^Official Project Name$/);
});

it('with a tooltip shows the nickname and the official name only on hover', async () => {
  render(
    <Nicknamed name="Official Task" nickname="Equipment" secondary="tooltip" />
  );
  expect(screen.queryByText('Official Task')).not.toBeInTheDocument();
  await userEvent.setup().hover(screen.getByText('Equipment'));
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Official Task');
});

it('renders nothing when there is no name and no nickname', () => {
  const { container } = render(<Nicknamed name={null} nickname={undefined} />);
  expect(container).toBeEmptyDOMElement();
});
