import styled from 'styled-components';

export const SliderWrapper = styled.label`
  box-sizing: border-box;
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 1rem;
  font-size: 14px;
  /* The row is as high as its slider, not as the page's line-height. */
  line-height: 1;
  /* The speaker icons and the L / R words take the theme's text colour, not
     the page's. */
  color: ${(props) => props.theme.textColor};
`;
