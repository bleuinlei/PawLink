import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export default function WaveBackground() {
  return (
    <View style={styles.container} pointerEvents="none">
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 400 260"
        preserveAspectRatio="none"
      >
        {/* Blue outer curve */}
        <Path
          d="M0 105 Q200 -15 400 105 L400 260 L0 260 Z"
          fill="#56A5FB"
        />

        {/* Green curve */}
        <Path
          d="M0 145 Q200 35 400 145 L400 260 L0 260 Z"
          fill="#93CC65"
        />

        {/* Yellow curve */}
        <Path
          d="M0 180 Q200 80 400 180 L400 260 L0 260 Z"
          fill="#FFCE67"
        />

        {/* Orange inner curve */}
        <Path
          d="M0 215 Q200 125 400 215 L400 260 L0 260 Z"
          fill="#FF9F4B"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 50,
    left: 0,
    right: 0,
    height: 200,
  },
});