import styled from 'styled-components';

export const ButtonGroup = styled.div`
  /* As high as its buttons, whatever the page's line-height: the four rows of
     the default panel are 24 px each and have no pixel to spare in a 100 px
     track. */
  flex-shrink: 0;
  line-height: 0;

  :where(& > *) {
    line-height: 1;
  }

  button:not(:first-child) {
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
  }

  button:not(:last-child) {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
  }
`;
