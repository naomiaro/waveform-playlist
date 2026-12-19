import styled from 'styled-components';

export const ButtonGroup = styled.div`
  /* As high as its buttons, whatever the page's line-height: the default
     panel's 26 px header and three rows of 24 px fill a 100 px track inside
     its border. */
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
